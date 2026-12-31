import { createGateway, GatewayError, GatewayModelNotFoundError, type GatewayProvider } from "@ai-sdk/gateway";
import {
  APICallError,
  embedMany,
  generateText,
  jsonSchema,
  NoObjectGeneratedError,
  NoOutputGeneratedError,
  Output,
  RetryError,
  type EmbeddingModel as SdkEmbeddingModel,
  type LanguageModel as SdkLanguageModel,
} from "ai";
import * as Arr from "effect/Array";
import * as Config from "effect/Config";
import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as Batches from "./batches.ts";
import * as Embeddings from "./embeddings.ts";
import {
  type AiError,
  AiKeyMissing,
  AiModelNotFound,
  AiOutputInvalid,
  AiRefused,
  AiRequestFailed,
  AiTimeout,
  AiUnavailable,
  type Operation,
} from "./errors.ts";
import * as Models from "./models.ts";
import * as TextGeneration from "./text-generation.ts";

type BatchApi = ReturnType<GatewayProvider["experimental_batch"]>;
type BatchItem = Awaited<ReturnType<BatchApi["doGetBatchResults"]>> extends ReadableStream<infer Item> ? Item : never;

export class AiProvider extends Context.Service<
  AiProvider,
  {
    readonly languageModel: (modelId: string) => SdkLanguageModel;
    readonly embeddingModel: (modelId: string) => SdkEmbeddingModel;
    readonly experimental_batch: () => BatchApi;
  }
>()("@stargrep/ai/gateway/AiProvider") {}

// A summary thinks before it answers. Single calls at high took 8 to 15 s for up to 3,400 output tokens, and the batch's
// longest answer ran 5,041, so this leaves the SDK's three retries room after a slow first try.
const textTimeout = Duration.minutes(2);
const embedTimeout = Duration.seconds(30);
const batchTimeout = Duration.hours(24);
const batchPollInterval = Duration.seconds(10);
// The SDK retries a model request that the provider marks retryable, inside the port's timeout. It waits as long as a
// retry-after under a minute asks. The batch API has no SDK retries, so its calls retry here as many times.
const retries = 3;
const batchCallRetry = {
  schedule: Schedule.exponential("1 second").pipe(Schedule.jittered),
  times: retries,
  while: (error: AiError) => error._tag === "AiUnavailable",
};
// Each batch API call has its own deadline, so a stalled request never holds a driver past its lease.
const startDeadline = Duration.minutes(2);
const statusDeadline = Duration.minutes(1);
const resultsDeadline = Duration.minutes(10);
// A status check during a wait of up to 24 hours rides out an outage of about half an hour, backing off to a minute
// between tries, rather than give up on a batch the provider is still running after a few seconds of 5xx.
const pollRetry = {
  schedule: Schedule.exponential("2 seconds").pipe(
    Schedule.modifyDelay(({ duration }) => Effect.succeed(Duration.min(duration, Duration.minutes(1)))),
  ),
  times: 30,
  while: (error: AiError) => error._tag === "AiUnavailable" || error._tag === "AiTimeout",
};

const silenceSdkWarnings = () => {
  globalThis.AI_SDK_LOG_WARNINGS = false;
};

const detailOf = (cause: unknown) => {
  if (APICallError.isInstance(cause)) return `${cause.name} with status ${cause.statusCode ?? "none"}`;
  if (GatewayError.isInstance(cause)) return `${cause.name} with status ${cause.statusCode}`;
  return cause instanceof Error ? cause.name : "unknown error";
};

const statusOf = (cause: unknown) =>
  APICallError.isInstance(cause) || GatewayError.isInstance(cause) ? cause.statusCode : undefined;

const isRetryable = (cause: unknown) =>
  (APICallError.isInstance(cause) || GatewayError.isInstance(cause)) && cause.isRetryable;

// The SDK reports a provider's refusal, such as Anthropic's refusal stop reason, as a content-filter finish.
const refusedFinish = "content-filter";
const refusal = (operation: Operation, model: string) =>
  new AiRefused({ operation, model, detail: `finish reason ${refusedFinish}` });

const fromSdkError = (operation: Operation, model: string) => (thrown: unknown) => {
  const cause = RetryError.isInstance(thrown) ? thrown.lastError : thrown;
  const attempts = RetryError.isInstance(thrown) ? ` after ${thrown.errors.length} attempts` : "";
  if (GatewayModelNotFoundError.isInstance(cause)) return new AiModelNotFound({ model });
  if (NoObjectGeneratedError.isInstance(cause))
    return cause.finishReason === refusedFinish
      ? refusal(operation, model)
      : new AiOutputInvalid({ operation, model, detail: "the model did not return a JSON object" });
  if (isRetryable(cause)) return new AiUnavailable({ operation, model, detail: `${detailOf(cause)}${attempts}` });
  return new AiRequestFailed({ operation, model, detail: `${detailOf(cause)}${attempts}` });
};

const decodeJson = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Unknown));

// The Gateway reports each answer's price in its provider metadata, as decimal strings. gatewayCost is what it debited,
// cost plus any surcharge. A call it debits nothing for, such as one on the provider's own key or on credits, reports 0
// there and still names the list price as marketCost, which the provider bills. So a debit above 0 is the cost, then the
// list price, and an answer with neither has no cost to report.
const Billed = Schema.Union([Schema.Finite, Schema.FiniteFromString]);
const decodeBilling = Schema.decodeUnknownOption(
  Schema.Struct({
    gateway: Schema.Struct({
      cost: Schema.optional(Billed),
      gatewayCost: Schema.optional(Billed),
      marketCost: Schema.optional(Billed),
    }),
  }),
);
const costOf = (metadata: unknown) =>
  Option.getOrUndefined(
    Option.flatMapNullishOr(decodeBilling(metadata), ({ gateway }) => {
      const debited = gateway.gatewayCost ?? gateway.cost;
      return debited !== undefined && debited > 0 ? debited : gateway.marketCost;
    }),
  );

// The SDK checks only a batch item's ID and status, so an answered item may come without its finish reason.
const refusedItem = (result: { readonly finishReason?: { readonly unified?: string } | undefined }) =>
  result.finishReason?.unified === refusedFinish;

const batchItemResult = (model: string, item: BatchItem): Effect.Effect<TextGeneration.RunResult, AiError> => {
  if (item.type !== "text") {
    return Effect.fail(new AiRequestFailed({ operation: "generate", model, detail: "batch item is not text" }));
  }
  if (item.status !== "succeeded") {
    const code = item.error?.code ?? item.error?.type;
    return Effect.fail(
      new AiRequestFailed({
        operation: "generate",
        model,
        detail: `batch item ${item.status}${code === undefined ? "" : ` with ${code}`}`,
      }),
    );
  }
  if (refusedItem(item.result)) return Effect.fail(refusal("generate", model));
  const text = item.result.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("");
  return decodeJson(text).pipe(
    Effect.map((output) => ({
      output,
      usage: {
        inputTokens: item.result.usage.inputTokens.total,
        outputTokens: item.result.usage.outputTokens.total,
        reasoningTokens: item.result.usage.outputTokens.reasoning,
        costUsd: costOf(item.result.providerMetadata),
      },
    })),
    Effect.catchTags({
      SchemaError: () =>
        Effect.fail(
          new AiOutputInvalid({ operation: "generate", model, detail: "the model did not return a JSON object" }),
        ),
    }),
  );
};

type BatchStatus = Awaited<ReturnType<BatchApi["doGetBatchStatus"]>>;

// A status check answered with 404 names a batch the provider does not know, which is a value, not a
// failure: a caller holding a batch ID from an earlier run sends its request again.
class BatchNotFound extends Schema.TaggedError<BatchNotFound, { readonly brand: unique symbol }>()(
  "BatchNotFound",
  {},
) {}

const batchApi = (provider: AiProvider["Service"], model: string) => {
  const timedOut = (deadline: Duration.Duration) =>
    new AiTimeout({ operation: "generate", model, timeoutMillis: Duration.toMillis(deadline) });
  const call = <A>(run: (abortSignal: AbortSignal) => PromiseLike<A>, deadline: Duration.Duration) =>
    Effect.tryPromise({ try: run, catch: fromSdkError("generate", model) }).pipe(
      Effect.timeoutOrElse({ duration: deadline, orElse: () => Effect.fail(timedOut(deadline)) }),
      Effect.retry(batchCallRetry),
    );

  const start = Effect.fn("Gateway.startBatch")(function* (request: Batches.BatchRequest) {
    const key = yield* Batches.requestKey(request);
    const started = yield* call(
      (abortSignal) =>
        provider.experimental_batch().doStartBatch({
          requests: request.prompts.map((prompt, index) => ({
            id: String(index),
            type: "text" as const,
            modelId: request.model,
            options: {
              prompt: [
                { role: "system" as const, content: request.system },
                { role: "user" as const, content: [{ type: "text" as const, text: prompt }] },
              ],
              responseFormat: { type: "json" as const, schema: request.jsonSchema },
              ...(request.reasoning === undefined ? {} : { reasoning: request.reasoning }),
            },
          })),
          providerOptions: { gateway: { idempotencyKey: key } },
          abortSignal,
        }),
      startDeadline,
    );
    yield* Effect.annotateCurrentSpan({ "ai.batch.id": started.batchId, "ai.batch.size": request.prompts.length });
    yield* Effect.logInfo("Gateway batch started", {
      batchId: started.batchId,
      requests: request.prompts.length,
      status: started.rawStatus ?? started.status,
    });
    return started;
  });

  const checkStatus = (batchId: string) =>
    Effect.tryPromise({
      try: (abortSignal) => provider.experimental_batch().doGetBatchStatus({ batchId, abortSignal }),
      catch: (cause) => (statusOf(cause) === 404 ? new BatchNotFound() : fromSdkError("generate", model)(cause)),
    }).pipe(Effect.timeoutOrElse({ duration: statusDeadline, orElse: () => Effect.fail(timedOut(statusDeadline)) }));

  const status = (batchId: string) =>
    checkStatus(batchId).pipe(
      Effect.retry({ ...pollRetry, while: (error) => error._tag !== "BatchNotFound" && pollRetry.while(error) }),
    );

  const poll = (batchId: string) =>
    status(batchId).pipe(
      Effect.repeat({
        schedule: Schedule.spaced(batchPollInterval),
        until: (current) => current.status !== "pending",
      }),
    );

  const read = Effect.fnUntraced(function* (batchId: string, finished: BatchStatus, size: number) {
    yield* Effect.logInfo("Gateway batch finished", {
      batchId,
      status: finished.rawStatus ?? finished.status,
      completed: finished.requestCounts?.completed ?? null,
      failed: finished.requestCounts?.failed ?? null,
    });
    const results = call(async (abortSignal) => {
      const reader = (await provider.experimental_batch().doGetBatchResults({ batchId, abortSignal })).getReader();
      const read: Array<BatchItem> = [];
      for (let next = await reader.read(); !next.done; next = await reader.read()) read.push(next.value);
      return read;
    }, resultsDeadline);
    const failed = Batches.Collected.Failed({
      detail: `batch failed with ${finished.error?.code ?? finished.error?.type ?? "no code"}`,
    });
    // A batch the provider failed may still have answered, and billed, some items. Their answers are read so only the
    // rest are asked again. When the provider reports none, or serves no results for a failed batch, it failed whole.
    if (finished.status === "failed" && finished.requestCounts?.completed === 0) return failed;
    const items =
      finished.status === "failed"
        ? yield* results.pipe(Effect.orElseSucceed((): ReadonlyArray<BatchItem> => []))
        : yield* results;
    if (finished.status === "failed" && items.length === 0) return failed;
    const byId = new Map<string, BatchItem>(items.map((item) => [item.id, item]));
    return Batches.Collected.Answered({
      items: yield* Effect.forEach(Arr.makeBy(size, String), (id) => {
        const item = byId.get(id);
        return item === undefined ? Effect.undefined : Effect.result(batchItemResult(model, item));
      }),
    });
  });

  const answered = (collected: Batches.Collected) =>
    Batches.Collected.$match(collected, {
      Answered: ({ items }) => Effect.succeed(items),
      Failed: ({ detail }) => Effect.fail(new AiRequestFailed({ operation: "generate", model, detail })),
      Unknown: () =>
        Effect.fail(new AiRequestFailed({ operation: "generate", model, detail: "the provider has no such batch" })),
    });

  // A batch the start found already finished, such as a replay of one paid for earlier, is read without polling.
  const run = Effect.fn("Gateway.runBatch")(function* (request: TextGeneration.RunBatchRequest) {
    const started = yield* start({ model, ...request });
    const finished =
      started.status !== "pending"
        ? started
        : yield* poll(started.batchId).pipe(
            Effect.catchTags({
              BatchNotFound: () =>
                Effect.fail(
                  new AiRequestFailed({ operation: "generate", model, detail: "the provider has no such batch" }),
                ),
            }),
          );
    return yield* Effect.flatMap(read(started.batchId, finished, request.prompts.length), answered);
  });

  const submit = (request: Batches.BatchRequest) => Effect.map(start(request), (started) => started.batchId);

  const finished = Effect.fn("Gateway.batchFinished")((batchId: string) =>
    checkStatus(batchId).pipe(
      Effect.retry({
        ...batchCallRetry,
        while: (error) => error._tag !== "BatchNotFound" && batchCallRetry.while(error),
      }),
      Effect.map((current) => current.status !== "pending"),
      Effect.catchTags({ BatchNotFound: () => Effect.succeed(true) }),
    ),
  );

  const collect = Effect.fn("Gateway.collectBatch")(function* (batchId: string, size: number) {
    const finished = yield* poll(batchId).pipe(
      Effect.map((current): BatchStatus | null => current),
      Effect.catchTags({ BatchNotFound: () => Effect.succeed(null) }),
    );
    if (finished === null) return Batches.Collected.Unknown({ batchId });
    return yield* read(batchId, finished, size);
  });

  return { run, submit, finished, collect };
};

export interface TextOptions {
  readonly timeout: Duration.Duration;
  readonly maxRetries: number;
  readonly batch: boolean;
  readonly purpose: string;
}

const defaultTextOptions: TextOptions = {
  timeout: textTimeout,
  maxRetries: retries,
  batch: true,
  purpose: "summary",
};

export const layerTextGeneration = (model: string, options: Partial<TextOptions> = {}) => {
  const { timeout, maxRetries, batch, purpose } = { ...defaultTextOptions, ...options };
  return Layer.effect(
    TextGeneration.TextGeneration,
    Effect.andThen(
      Effect.sync(silenceSdkWarnings),
      AiProvider.useSync((provider) =>
        TextGeneration.make({
          provider: "gateway",
          model,
          purpose,
          timeout,
          run: (request) =>
            Effect.tryPromise({
              try: (abortSignal) =>
                generateText({
                  model: provider.languageModel(model),
                  output: Output.object({ schema: jsonSchema(request.jsonSchema) }),
                  system: request.system,
                  prompt: request.prompt,
                  maxRetries,
                  abortSignal,
                  reasoning: request.reasoning,
                }),
              catch: fromSdkError("generate", model),
            }).pipe(
              Effect.flatMap((result) => {
                if (result.finishReason === refusedFinish) return Effect.fail(refusal("generate", model));
                // The SDK's output getter throws when the last step stopped without text, such as on a length limit.
                return Effect.try({
                  try: () => ({
                    output: result.output,
                    usage: {
                      inputTokens: result.usage.inputTokens,
                      outputTokens: result.usage.outputTokens,
                      reasoningTokens: result.usage.outputTokenDetails.reasoningTokens,
                      costUsd: costOf(result.providerMetadata),
                    },
                  }),
                  catch: (cause) =>
                    NoOutputGeneratedError.isInstance(cause)
                      ? new AiOutputInvalid({
                          operation: "generate",
                          model,
                          detail: `the model returned no output, finish reason ${result.finishReason}`,
                        })
                      : fromSdkError("generate", model)(cause),
                });
              }),
            ),
          ...(batch ? { batch: { timeout: batchTimeout, run: batchApi(provider, model).run } } : {}),
        }),
      ),
    ),
  );
};

export const layerEmbeddings = (model: Models.EmbeddingModel, purpose = "repo") =>
  Layer.effect(
    Embeddings.Embeddings,
    Effect.andThen(
      Effect.sync(silenceSdkWarnings),
      AiProvider.useSync((provider) =>
        Embeddings.make({
          provider: "gateway",
          model,
          purpose,
          timeout: embedTimeout,
          run: (values) =>
            Effect.tryPromise({
              try: (abortSignal) =>
                embedMany({
                  model: provider.embeddingModel(model.id),
                  values: [...values],
                  dimensions: model.dimensions,
                  maxRetries: retries,
                  abortSignal,
                }),
              catch: fromSdkError("embed", model.id),
            }).pipe(
              Effect.map((result) => ({
                vectors: result.embeddings,
                tokens: result.usage.tokens,
                costUsd: costOf(result.providerMetadata),
              })),
            ),
        }),
      ),
    ),
  );

// The batch API alone, for a caller that keeps its own manifest of what it sent, such as the prefill.
export const layerBatches = (model: string) =>
  Layer.effect(
    Batches.Batches,
    Effect.andThen(
      Effect.sync(silenceSdkWarnings),
      AiProvider.useSync((provider) => {
        const { submit, finished, collect } = batchApi(provider, model);
        return Batches.Batches.of({ provider: "gateway", model, submit, finished, collect });
      }),
    ),
  );

export const keyMissingText = (model: string) =>
  Layer.succeed(
    TextGeneration.TextGeneration,
    TextGeneration.make({
      provider: "gateway",
      model,
      timeout: textTimeout,
      run: Effect.fn("Gateway.keyMissing")(function* () {
        return yield* new AiKeyMissing({ operation: "generate", model });
      }),
    }),
  );

export const keyMissingEmbeddings = (model: Models.EmbeddingModel) =>
  Layer.succeed(
    Embeddings.Embeddings,
    Embeddings.make({
      provider: "gateway",
      model,
      timeout: embedTimeout,
      run: Effect.fn("Gateway.keyMissing")(function* () {
        return yield* new AiKeyMissing({ operation: "embed", model: model.id });
      }),
    }),
  );

export const layerKeyMissing = Layer.merge(
  keyMissingText(Models.summaryModel),
  keyMissingEmbeddings(Models.embeddingModel),
);

export const layerProvider = (config: { readonly apiKey: Redacted.Redacted<string> }) =>
  Layer.sync(AiProvider, () => AiProvider.of(createGateway({ apiKey: Redacted.value(config.apiKey) })));

export const apiKeyName = "AI_GATEWAY_API_KEY";

export const layerProviderConfig = Layer.unwrap(
  Config.Redacted(apiKeyName).pipe(Effect.map((apiKey) => layerProvider({ apiKey }))),
);

export const layerPlanner = layerTextGeneration(Models.plannerModel, {
  timeout: Duration.seconds(4),
  maxRetries: 0,
  purpose: "plan",
});

export const layerPlannerTextGeneration = layerPlanner.pipe(Layer.provide(layerProviderConfig));

export const layerModels = <E, R>(provider: Layer.Layer<AiProvider, E, R>, options: Partial<TextOptions> = {}) =>
  Layer.merge(layerTextGeneration(Models.summaryModel, options), layerEmbeddings(Models.embeddingModel)).pipe(
    Layer.provide(provider),
  );

export const layer = layerModels(layerProviderConfig);

type ApiKey = Option.Option<Redacted.Redacted<string>>;

export const layerModelsForKey = (key: ApiKey, options: Partial<TextOptions> = {}) =>
  Option.match(key, {
    onNone: () => layerKeyMissing,
    onSome: (apiKey) => layerModels(layerProvider({ apiKey }), options),
  });

export const layerSearchForKey = (key: ApiKey) =>
  Option.match(key, {
    onNone: () => Layer.merge(keyMissingText(Models.plannerModel), keyMissingEmbeddings(Models.embeddingModel)),
    onSome: (apiKey) =>
      Layer.merge(layerPlanner, layerEmbeddings(Models.embeddingModel, "query")).pipe(
        Layer.provide(layerProvider({ apiKey })),
      ),
  });
