import type { JSONSchema7 } from "ai";
import * as Context from "effect/Context";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import type * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import { type AiError, AiRequestFailed } from "./errors.ts";
import { Reasoning, type RunResult } from "./text-generation.ts";

// One provider batch request, exactly as it is sent: the model, the system prompt, the provider schema, the prompts in
// order, and the reasoning setting. A caller that stores it can send the same bytes again after a crash. attempt is set
// on a second batch for prompts the first answered badly, so it gets its own idempotency key even when it asks every
// prompt again. A request stored before batches carried reasoning has none, and is sent again without it.
export const BatchRequest = Schema.Struct({
  model: Schema.String,
  system: Schema.String,
  // The provider reads the schema as opaque JSON, so it is kept as it was written.
  jsonSchema: Schema.declare((input): input is JSONSchema7 => typeof input === "object" && input !== null),
  prompts: Schema.Array(Schema.String),
  attempt: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThan(1))),
  reasoning: Schema.optionalKey(Reasoning),
});
export type BatchRequest = typeof BatchRequest.Type;

const Json = Schema.fromJsonString(Schema.Unknown);
const encodeJson = Schema.encodeUnknownEffect(Json);

const toHex = (bytes: ArrayBuffer) =>
  Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");

// The idempotency key of a request: a hash of the model, system, schema, and prompts in order, then the attempt and the
// reasoning setting when it has them. The Gateway replays a batch start that repeats a key with the same body, so a run
// that dies while it waits finds its batch again instead of paying for it twice. A request without the newer fields
// keeps the key it was stored under.
export const requestKey = (request: BatchRequest) =>
  encodeJson([
    request.model,
    request.system,
    request.jsonSchema,
    request.prompts,
    ...(request.attempt === undefined ? [] : [request.attempt]),
    ...(request.reasoning === undefined ? [] : [request.reasoning]),
  ]).pipe(
    Effect.orDie,
    Effect.flatMap((text) => Effect.promise(() => crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))),
    Effect.map((digest) => `stargrep-batch-${toHex(digest)}`),
  );

// The raw answer to item i of a batch, or undefined when the provider returned none for it.
export type BatchItems = ReadonlyArray<Result.Result<RunResult, AiError> | undefined>;

// What collecting a batch found. Answered holds every item. Failed means the provider failed the batch itself, so it
// will answer nothing more. Unknown means the provider has no batch with that ID. Any other failure is an error, and
// says nothing about the batch.
export type Collected = Data.TaggedEnum<{
  Answered: { readonly items: BatchItems };
  Failed: { readonly detail: string };
  Unknown: { readonly batchId: string };
}>;
export const Collected = Data.taggedEnum<Collected>();

// A provider's batch API, split where a caller must record the provider's batch ID before it waits. submit starts the
// batch, or finds the one an earlier submit of the same request started. collect waits for it to finish and reads
// every item. finished asks once whether collect would find the batch done, so a caller that must not wait can leave a
// running one for later, and a batch the provider does not know counts as done. None decodes an answer, so the port's schema and the caller's fallback stay in one place.
export class Batches extends Context.Service<
  Batches,
  {
    readonly provider: string;
    readonly model: string;
    readonly submit: (request: BatchRequest) => Effect.Effect<string, AiError>;
    readonly finished: (batchId: string) => Effect.Effect<boolean, AiError>;
    readonly collect: (batchId: string, size: number) => Effect.Effect<Collected, AiError>;
  }
>()("@stargrep/ai/batches") {}

// For a provider without a batch API, such as the Claude Code CLI, and for a stage that sends no batches.
export const layerNone = (provider: string) => {
  const none = new AiRequestFailed({ operation: "generate", model: provider, detail: "no batch API" });
  return Layer.succeed(
    Batches,
    Batches.of({
      provider,
      model: provider,
      submit: Effect.fn("NoBatches.submit")(() => Effect.fail(none)),
      finished: Effect.fn("NoBatches.finished")(() => Effect.fail(none)),
      collect: Effect.fn("NoBatches.collect")(() => Effect.fail(none)),
    }),
  );
};
