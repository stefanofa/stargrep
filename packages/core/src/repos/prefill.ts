import * as Batches from "@stargrep/ai/batches";
import * as Embeddings from "@stargrep/ai/embeddings";
import { type AiError, AiOutputInvalid, AiRequestFailed } from "@stargrep/ai/errors";
import { summaryRecipe } from "@stargrep/ai/models";
import { countTokens } from "@stargrep/ai/port";
import * as Summarize from "@stargrep/ai/summarize";
import * as TextGeneration from "@stargrep/ai/text-generation";
import * as Analytics from "@stargrep/analytics/analytics";
import * as Db from "@stargrep/db";
import { Embedding, type EmbeddingModelMismatch } from "@stargrep/db/embedding";
import type { DbQueryFailed, DbRowInvalid } from "@stargrep/db/errors";
import { type GitHubError, isPermanent } from "@stargrep/github/errors";
import * as GitHub from "@stargrep/github/github";
import type { ObjectId, RepoFacts, RepoId } from "@stargrep/github/schemas";
import type { BatchId } from "@stargrep/knowledge/ids";
import * as Arr from "effect/Array";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Match from "effect/Match";
import * as Option from "effect/Option";
import * as Order from "effect/Order";
import * as Ref from "effect/Ref";
import * as Result from "effect/Result";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as RepoKnowledge from "../knowledge/repo-knowledge.ts";
import { waitForGitHub } from "../limits/github-wait.ts";
import * as RateLine from "../limits/rate-line.ts";
import * as BatchManifests from "./batch-manifests.ts";
import { batchLease, decodeStored, type Item, type StoredItem, type StoredRequest } from "./batch-manifests.ts";
import * as BlobStore from "./blob-store.ts";
import { AnswerNotSaved, ownError, settlement } from "./enrich-repo.ts";
import * as EnrichRetry from "./enrich-retry.ts";

export const leaseRenewal = Duration.hours(1);
// A batch still unanswered after the provider's window and an hour more is left open for a later run.
export const collectDeadline = Duration.hours(25);
// A driver holds the prefill while its heartbeat is fresh. A crashed driver's claim goes stale after ownerStale.
export const ownerHeartbeat = Duration.seconds(15);
export const ownerStale = Duration.minutes(1);
// Capture flushes a group when it reaches any of these, so one commit A and one commit B cover each group.
export const groupRows = 64;
export const groupBytes = 1_000_000;
export const groupDeadline = Duration.seconds(2);
// CLI prompts asked at once per chunk, READMEs read at once per chunk, and embedding saves sent at once per group.
const directConcurrency = 4;
const readmeConcurrency = 4;
const embedSaveConcurrency = 4;
// Model calls in a row that may fail for reasons no repo caused, such as a spent subscription, a lapsed login, or an
// outage, before the run stops rather than settle every repo left as failed.
const modelFailureLimit = 50;
// A chunk that failed for a reason that can pass, such as a lost connection, a GitHub 502, or a laptop waking from
// sleep, is tried again for about a quarter of an hour. An outage longer than that stops the run, and a rerun resumes.
const chunkRetry = Schedule.exponential("5 seconds").pipe(
  Schedule.jittered,
  Schedule.modifyDelay(({ duration }) => Effect.succeed(Duration.min(duration, Duration.minutes(5)))),
);
const chunkRetries = 8;

const decodeEmbedding = Schema.decodeUnknownEffect(Embedding);

// What became of one repo in a run.
export const outcomes = [
  // Already summarized under the current recipe, or gone, so the run made no GitHub call for it.
  "done",
  // GitHub resolved no public repo with the archive's ID under its name.
  "unresolved",
  // Its README could not be read, for a reason of its own.
  "unreadable",
  // Its facts are saved, and another attempt holds it or no summary is due.
  "held",
  // Its answer is saved.
  "saved",
  // Its answer is kept as history only, because its README or inputs moved on while the batch was open.
  "stale",
  // Its answer failed and is settled: counted against the repo, capped for a refusal, or its lease given back. Or GitHub
  // sent its facts in a shape the decoder refuses or left them unanswered even alone, so it was never asked, and a rerun
  // reads it again.
  "failed",
  // It still holds its manifest's lease, so the next run resumes it.
  "waiting",
] as const;
export type Outcome = (typeof outcomes)[number];

// Tokens one batch answer used. A resume collects the same answer again, so a reader counts each manifest and repo once.
export interface ItemUsage {
  readonly manifest: BatchId;
  readonly repoId: RepoId;
  readonly inputTokens: number | undefined;
  readonly outputTokens: number | undefined;
  readonly reasoningTokens?: number | undefined;
}

// How long one provider batch's answers took to capture, project, and embed once they were in hand, for the pilot's
// writes gate. It leaves out the wait for the batch and any fallback batch.
export interface CaptureTime {
  readonly items: number;
  readonly seconds: number;
}

// A manifest kept open because the driver cannot safely send or read it, with what an operator needs to unblock it.
// Its leases are kept until they run out, so nothing pays for its repos while someone restores the object or confirms
// the batch is gone.
export interface Stuck {
  readonly id: BatchId;
  readonly requestObject: string;
  readonly providerBatchId: string | null;
  // missing: the request object is gone. unreadable: it does not decode. changed: it no longer hashes to the
  // manifest's key. unknown-batch: the provider no longer knows the recorded batch.
  readonly reason: "missing" | "unreadable" | "changed" | "unknown-batch";
}

export interface PrefillReport {
  readonly outcomes: ReadonlyMap<RepoId, Outcome>;
  readonly unresolved: ReadonlyArray<GitHub.Unresolved>;
  readonly manifests: {
    readonly resumed: number;
    readonly dropped: number;
    readonly created: number;
    readonly closed: number;
    // Fallback manifests: second batches for items the first answered badly.
    readonly fallbacks: number;
    readonly stuck: ReadonlyArray<Stuck>;
  };
  // Tokens each batch answer used, as the provider reported them.
  readonly usage: ReadonlyArray<ItemUsage>;
  // Repos whose first batch answer was missing or did not decode, so a fallback batch asked them again.
  readonly retried: ReadonlyArray<RepoId>;
  // Items paid for a second time: a resend the provider answered with a new batch instead of the recorded one, or a
  // CLI prompt asked again after a crash, which no provider can deduplicate.
  readonly repaid: number;
  readonly captures: ReadonlyArray<CaptureTime>;
}

// What a run has done so far. A caller that passes its own can still report a run that was interrupted.
export interface Progress {
  readonly outcomes: Map<RepoId, Outcome>;
  readonly unresolved: Array<GitHub.Unresolved>;
  readonly usage: Array<ItemUsage>;
  readonly counts: { resumed: number; dropped: number; created: number; closed: number; fallbacks: number };
  readonly stuck: Array<Stuck>;
  readonly retried: Array<RepoId>;
  readonly captures: Array<CaptureTime>;
  repaid: number;
}

export const progress = (): Progress => ({
  outcomes: new Map(),
  unresolved: [],
  usage: [],
  counts: { resumed: 0, dropped: 0, created: 0, closed: 0, fallbacks: 0 },
  stuck: [],
  retried: [],
  captures: [],
  repaid: 0,
});

export const reportOf = (done: Progress): PrefillReport => ({
  outcomes: done.outcomes,
  unresolved: done.unresolved,
  manifests: { ...done.counts, stuck: done.stuck },
  usage: done.usage,
  retried: done.retried,
  repaid: done.repaid,
  captures: done.captures,
});

export interface PrefillOptions {
  readonly refs: ReadonlyArray<GitHub.ArchiveRef>;
  readonly adapter: Db.BatchAdapter;
  readonly chunk: number;
  readonly concurrency: number;
  readonly progress?: Progress;
  // Asks repos whose summary is current under the recipe too, once per recipe, for a pilot on a branch of prod.
  readonly askCurrent?: boolean;
  // Sends a recorded batch's request again when the provider says it does not know the batch. Off, such a manifest is
  // stuck, since a wrong 404, such as from a key of another project, would pay for the batch again.
  readonly resendUnknown?: boolean;
  // How much the summary model may think, for a trial. Each stored request records it, so a resumed manifest and its
  // fallback ask at the level they were written with. Defaults to the summary's own, none.
  readonly summaryReasoning?: TextGeneration.Reasoning;
  // The Worker's run, which never waits for a batch. It first joins the summaries enrichment gathered into one manifest,
  // at most chunk of them, sends what is unsent, and collects only the batches that finished. It never renews a
  // lease, so a batch the provider forgets or never finishes leaves its repos due again when that runs out. A summary
  // whose batch failed or was refused counts one failure, so the sweep asks for it directly instead of in another batch.
  readonly detached?: boolean;
}

// Another driver holds the prefill and its heartbeat is fresh.
export class PrefillBusy extends Schema.TaggedError<PrefillBusy, { readonly brand: unique symbol }>()(
  "PrefillBusy",
  {},
) {
  override get message(): string {
    return "Another prefill driver is running against this database";
  }
}

// This driver's claim went stale and another took the prefill, so it stops before it touches a manifest again.
export class PrefillOwnershipLost extends Schema.TaggedError<PrefillOwnershipLost, { readonly brand: unique symbol }>()(
  "PrefillOwnershipLost",
  {},
) {
  override get message(): string {
    return "This prefill driver lost the prefill to another driver";
  }
}

// The model failed modelFailureLimit calls in a row for reasons no repo caused. The repos those calls asked keep their
// leases, so a later run asks them again.
export class ModelUnavailable extends Schema.TaggedError<ModelUnavailable, { readonly brand: unique symbol }>()(
  "ModelUnavailable",
  { failures: Schema.Int, error: Schema.String },
) {
  override get message(): string {
    return `The model failed ${this.failures} calls in a row, the last with ${this.error}, so the prefill stops`;
  }
}

export type PrefillAbort =
  | DbQueryFailed
  | DbRowInvalid
  | GitHubError
  | BlobStore.BlobStoreFailed
  | EmbeddingModelMismatch
  | PrefillBusy
  | PrefillOwnershipLost
  | ModelUnavailable;

// Whether a failure that stopped a chunk can pass on a second try, as the queue consumers judge it.
const passing = (error: PrefillAbort): boolean =>
  Match.valueTags(error, {
    DbQueryFailed: (failure) => failure.reason !== "query",
    DbRowInvalid: () => false,
    NotFound: () => false,
    Unauthorized: () => false,
    GitHubTokenMissing: () => false,
    RateLimited: () => true,
    TokenBudgetExhausted: () => true,
    GitHubRequestFailed: (failure) => !isPermanent(failure),
    GitHubResponseInvalid: (failure) => !isPermanent(failure),
    BlobStoreFailed: () => true,
    EmbeddingModelMismatch: () => false,
    PrefillBusy: () => false,
    PrefillOwnershipLost: () => false,
    ModelUnavailable: () => false,
  });

export class Prefill extends Context.Service<
  Prefill,
  {
    readonly run: (options: PrefillOptions) => Effect.Effect<PrefillReport, PrefillAbort>;
  }
>()("@stargrep/core/repos/prefill") {}

interface Answered {
  readonly item: StoredItem;
  readonly answer: Result.Result<Summarize.RepoSummary, AiError>;
  readonly direct: boolean;
}

// What the driver learned about a batch. Refused means the provider will not take the request, so no batch exists.
type Obtained = Batches.Collected | { readonly _tag: "Refused"; readonly detail: string };

// A batch lease that ends after each of these, since a lease's end names it and repos move between manifests by it.
const leaseAfter = (current: ReadonlyArray<DateTime.Utc>) =>
  Effect.map(DateTime.now, (now) =>
    current.reduce(
      (until, lease) => (DateTime.isGreaterThan(until, lease) ? until : DateTime.addDuration(lease, "1 millis")),
      DateTime.addDuration(now, batchLease),
    ),
  );

const budgetRetry = waitForGitHub<GitHubError>("Prefill");

// A README GitHub will not serve for reasons of this repo alone skips the repo. Anything every repo would hit stops
// the run, so a rerun can resume.
const unreadable = (error: GitHubError) =>
  error._tag === "NotFound" ||
  ((error._tag === "GitHubRequestFailed" || error._tag === "GitHubResponseInvalid") && isPermanent(error));

const notSaved = (error: DbQueryFailed | DbRowInvalid) =>
  error._tag === "DbQueryFailed"
    ? new AnswerNotSaved({
        reason: error.reason,
        sqlState: error.sqlState,
        refused: error.reason === "query" || error.reason === "constraint",
      })
    : new AnswerNotSaved({ reason: error._tag, sqlState: null, refused: true });

const answerBytes = (answered: Answered) =>
  Result.isSuccess(answered.answer) ? JSON.stringify(answered.answer.success).length : 0;

// Splits a group further so no commit carries more than groupBytes of answers.
const byBytes = (group: ReadonlyArray<Answered>): Array<Array<Answered>> => {
  const groups: Array<Array<Answered>> = [];
  let current: Array<Answered> = [];
  let bytes = 0;
  for (const answered of group) {
    const size = answerBytes(answered);
    if (current.length > 0 && bytes + size > groupBytes) {
      groups.push(current);
      current = [];
      bytes = 0;
    }
    current.push(answered);
    bytes += size;
  }
  if (current.length > 0) groups.push(current);
  return groups;
};

// A failed answer is asked once more in a fallback, unless the model refused it, which a second ask would repeat.
const askAgain = (answer: Result.Result<Summarize.RepoSummary, AiError>) =>
  Result.isFailure(answer) && answer.failure._tag !== "AiRefused";

const keyHeld = ({ repos }: KeyHeld) =>
  Effect.logError("Prefill chunk's request key is held by an open manifest, so it waits for that one", { repos });

// The answer an item gets when its batch had none that decodes: the error a direct call would have given, so settling
// it counts the same failures enrichment counts.
const unanswered = (raw: Batches.BatchItems[number], model: string): AiError =>
  raw === undefined
    ? new AiRequestFailed({ operation: "generate", model, detail: "batch item missing" })
    : Result.isFailure(raw)
      ? raw.failure
      : new AiOutputInvalid({ operation: "generate", model, detail: "structured output does not match the schema" });

const make = Effect.gen(function* () {
  const db = yield* Db.Db;
  const transactions = yield* Db.Transactions;
  const github = yield* GitHub.GitHub;
  const blobs = yield* BlobStore.BlobStore;
  const batches = yield* Batches.Batches;
  const textGeneration = yield* TextGeneration.TextGeneration;
  const embeddings = yield* Embeddings.Embeddings;

  const writeManifest = (input: Parameters<typeof BatchManifests.write>[0]) =>
    BatchManifests.write(input).pipe(
      Effect.provideService(Db.Db, db),
      Effect.provideService(BlobStore.BlobStore, blobs),
    );

  const run = Effect.fn("Prefill.run")(function* (options: PrefillOptions) {
    const owner = yield* BatchManifests.newId;
    const detached = options.detached ?? false;
    const done = options.progress ?? progress();
    const { outcomes: seen, unresolved, usage, counts, stuck, retried, captures } = done;
    // A repo keeps the first outcome the run gave it, so one a resumed manifest saved is not reported again as done.
    const mark = (ids: Iterable<RepoId>, outcome: Outcome) => {
      for (const id of ids) if (!seen.has(id)) seen.set(id, outcome);
    };
    const projector = yield* RepoKnowledge.projector.pipe(Effect.provideService(Db.Db, db));
    const model = options.adapter === "gateway-batch" ? batches.model : textGeneration.model;
    const source = (answered: Answered): Db.ReceiptSource =>
      (answered.direct ? textGeneration.provider : batches.provider) === "fake" ? "stand-in" : "model";
    // Every CLI call of the run shares these, so a resume that settles many manifests at once spawns no more processes
    // than the chunks would.
    const directPermits = yield* Semaphore.make(options.concurrency * directConcurrency);
    const failedInARow = yield* Ref.make(0);

    // The blob store only caches READMEs by object ID, so a read or a write it fails costs a GitHub request, never the
    // repo or the run.
    const uncached = (repoId: RepoId) => (error: BlobStore.BlobStoreFailed) =>
      Effect.logWarning("Prefill README cache failed, reading GitHub instead", {
        repoId,
        operation: error.operation,
      });
    const cached = (facts: RepoFacts, oid: ObjectId) =>
      blobs.get(BlobStore.readmeKey(oid)).pipe(
        Effect.catchTags({
          BlobStoreFailed: (error) => uncached(facts.id)(error).pipe(Effect.as(Option.none<string>())),
        }),
      );
    const keep = (facts: RepoFacts, oid: ObjectId, text: string) =>
      blobs.put(BlobStore.readmeKey(oid), text).pipe(Effect.catchTags({ BlobStoreFailed: uncached(facts.id) }));

    const readmes = Effect.fn("Prefill.readmes")(function* (chunk: ReadonlyArray<RepoFacts>) {
      const files = chunk.flatMap((facts) => (facts.readme === null ? [] : [{ facts, oid: facts.readme.oid }]));
      const stored = yield* Effect.forEach(
        files,
        ({ facts, oid }) =>
          Effect.map(
            cached(facts, oid),
            Option.map((text) => [oid, text] as const),
          ),
        { concurrency: readmeConcurrency },
      );
      const texts = new Map(stored.flatMap(Option.toArray));
      const missing = files.filter(({ oid }) => !texts.has(oid));
      const fetched =
        missing.length === 0
          ? new Map<ObjectId, string>()
          : yield* github
              .readmes(missing.map(({ facts, oid }) => ({ nodeId: facts.nodeId, oid })))
              .pipe(Effect.retry(budgetRetry));
      yield* Effect.forEach(
        missing,
        ({ facts, oid }) => {
          const text = fetched.get(oid);
          return text === undefined ? Effect.void : keep(facts, oid, text);
        },
        { concurrency: readmeConcurrency, discard: true },
      );
      return new Map([...texts, ...fetched]);
    });

    const readme = (
      facts: RepoFacts,
      texts: ReadonlyMap<ObjectId, string>,
    ): Effect.Effect<string | null, GitHubError> => {
      const oid = facts.readme?.oid;
      if (oid === undefined) return Effect.succeed(null);
      const text = texts.get(oid);
      if (text !== undefined) return Effect.succeed(text);
      return github.readme({ owner: facts.owner, name: facts.name, oid }).pipe(
        Effect.retry(budgetRetry),
        Effect.tap((read) => keep(facts, oid, read)),
      );
    };

    // One CLI call for an item. The CLI has no provider batch, so this is the whole answer on that adapter. A call that
    // fails for a reason no repo caused adds to a streak that a call the model answered ends.
    const askDirectly = ({ stored: item, text }: Item, reasoning: TextGeneration.Reasoning | undefined) =>
      Effect.result(
        Summarize.summarizePrompted({ text, input: item.input }, reasoning).pipe(
          Effect.provideService(TextGeneration.TextGeneration, textGeneration),
        ),
      ).pipe(
        directPermits.withPermit,
        Effect.tap((answer) =>
          Result.isFailure(answer) && !ownError(answer.failure)
            ? Effect.flatMap(
                Ref.updateAndGet(failedInARow, (count) => count + 1),
                (count) =>
                  count >= modelFailureLimit
                    ? Effect.fail(new ModelUnavailable({ failures: count, error: answer.failure._tag }))
                    : Effect.void,
              )
            : Ref.set(failedInARow, 0),
        ),
        Effect.map((answer): Answered => ({ item, answer, direct: true })),
      );

    // A batch answer decoded against its prompt, with the tokens the provider reported for it.
    const decode = (
      manifestId: BatchId,
      { stored: item }: Item,
      raw: Batches.BatchItems[number],
      answerModel: string,
    ): Effect.Effect<Result.Result<Summarize.RepoSummary, AiError>> => {
      if (raw === undefined || Result.isFailure(raw)) return Effect.succeed(Result.fail(unanswered(raw, answerModel)));
      const { output, usage: used } = raw.success;
      return Effect.all([
        countTokens(answerModel, "input", used.inputTokens),
        countTokens(answerModel, "output", used.outputTokens),
        Analytics.capture(
          Analytics.Event.ModelCall({
            operation: "generate",
            purpose: "summary",
            provider: batches.provider,
            model: answerModel,
            latencyMillis: undefined,
            inputTokens: used.inputTokens,
            outputTokens: used.outputTokens,
            cacheReadTokens: used.cacheReadTokens,
            cacheWriteTokens: used.cacheWriteTokens,
            costUsd: used.costUsd,
            error: undefined,
            traceId: undefined,
          }),
        ),
        Effect.sync(() => usage.push({ manifest: manifestId, repoId: item.repoId, ...used })),
      ]).pipe(
        Effect.andThen(Summarize.answerOf(item.input, output)),
        Effect.map((summary) => Result.succeed<Summarize.RepoSummary>(summary)),
        Effect.catchTags({ SchemaError: () => Effect.succeed(Result.fail(unanswered(raw, answerModel))) }),
      );
    };

    // Commit A for one group. A group the database refuses as a whole is saved one answer at a time, so a bad answer
    // fails only its own repo. A group lost to a reason any group could hit keeps its leases for a later run.
    const capture = (paid: ReadonlyArray<RepoKnowledge.Paid>) =>
      RepoKnowledge.capture(paid).pipe(
        Effect.provideService(Db.Db, db),
        Effect.map((captured) => captured.map((outcome) => Result.succeed<RepoKnowledge.Captured>(outcome))),
        Effect.catch((error) => {
          const failure = notSaved(error);
          return failure.refused && paid.length > 1
            ? Effect.forEach(paid, (one) =>
                RepoKnowledge.capture([one]).pipe(
                  Effect.provideService(Db.Db, db),
                  Effect.map((captured) =>
                    captured[0] === undefined
                      ? Result.fail<AnswerNotSaved>(failure)
                      : Result.succeed<RepoKnowledge.Captured>(captured[0]),
                  ),
                  Effect.catch((alone) => Effect.succeed(Result.fail(notSaved(alone)))),
                ),
              )
            : Effect.succeed(paid.map(() => Result.fail(failure)));
        }),
      );

    // Embeds the summaries a group saved. A failure other than a model mismatch only logs, because the repo stays
    // pending for its embedding and the sweep embeds it with no paid summary.
    const embed = Effect.fn("Prefill.embed")(
      function* (
        saved: ReadonlyArray<{
          readonly item: StoredItem;
          readonly summary: string;
          readonly keywords: ReadonlyArray<string>;
        }>,
      ) {
        if (saved.length === 0) return;
        const vectors = yield* embeddings.embed(
          saved.map(({ item, summary, keywords }) =>
            Summarize.embeddingText(
              { fullName: `${item.owner}/${item.name}`, description: item.description },
              { summary, keywords },
            ),
          ),
        );
        yield* Effect.forEach(
          Arr.zip(saved, vectors),
          ([{ item, summary, keywords }, vector]) =>
            Effect.flatMap(Effect.orDie(decodeEmbedding(vector)), (embedding) =>
              db.repos.saveEmbedding({
                id: item.repoId,
                owner: item.owner,
                name: item.name,
                embedding,
                summary,
                keywords,
                description: item.description,
                readmeOid: item.readmeOid,
              }),
            ),
          { concurrency: embedSaveConcurrency },
        );
      },
      Effect.catchIf(
        (error) => error._tag !== "EmbeddingModelMismatch",
        (error) => Effect.logWarning("Prefill embedding failed, the sweep embeds these repos", { error: error._tag }),
      ),
    );

    // One group: commit A, then every failed item settled while the manifest still holds it, then commit B and the
    // embeddings, so an abort in either never leaves a settled failure to be paid for again.
    const flush = Effect.fn("Prefill.flush")(function* (
      manifest: Db.Manifest,
      answerModel: string,
      group: ReadonlyArray<Answered>,
    ) {
      const modelOf = (entry: Answered) => (entry.direct ? textGeneration.model : answerModel);
      const answered = group.flatMap((entry) =>
        Result.isSuccess(entry.answer) ? [{ entry, summary: entry.answer.success }] : [],
      );
      const failedCalls = group.flatMap((entry) =>
        Result.isFailure(entry.answer) ? [{ entry, error: entry.answer.failure }] : [],
      );
      const captured = yield* capture(
        answered.map(({ entry, summary }): RepoKnowledge.Paid => {
          const { repoId, readmeOid, inputHash } = entry.item;
          return {
            batchId: manifest.id,
            recipe: manifest.recipe,
            repoId,
            readmeOid,
            inputHash,
            source: source(entry),
            model: modelOf(entry),
            answer: summary,
            lease: manifest.leaseUntil,
          };
        }),
      );
      const results = Arr.zip(answered, captured);
      for (const [{ entry }, outcome] of results) {
        if (Result.isSuccess(outcome)) mark([entry.item.repoId], outcome.success._tag === "Saved" ? "saved" : "stale");
      }
      const failures = [
        ...failedCalls.map(({ entry, error }) => ({ id: entry.item.repoId, error })),
        ...results.flatMap(([{ entry }, outcome]) =>
          Result.isFailure(outcome) ? [{ id: entry.item.repoId, error: outcome.failure }] : [],
        ),
      ].map(({ id, error }) => {
        const settled = settlement(error);
        return { id, error, settled: detached && settled === "release" ? ("count" as const) : settled };
      });
      yield* db.repos.settleFailures({
        until: manifest.leaseUntil,
        failures: failures.flatMap(({ id, settled }) => (settled === "keep" ? [] : [{ id, settled }])),
        at: yield* DateTime.now,
        retryDelays: EnrichRetry.retryDelays,
      });
      // Every failure that reaches a flush is final: the first batch's bad answers go to a fallback instead.
      yield* db.knowledge.recordFailed({
        id: manifest.id,
        repoIds: failures.flatMap(({ id, settled }) => (settled === "keep" ? [] : [id])),
      });
      for (const { id, settled } of failures) mark([id], settled === "keep" ? "waiting" : "failed");
      yield* Effect.forEach(
        failures,
        ({ id, error, settled }) =>
          Effect.logWarning("Prefill item failed", { repoId: id, error: error._tag, settled, detail: error.message }),
        { discard: true },
      );
      const saved = results.flatMap(([{ entry }, outcome]) =>
        Result.isSuccess(outcome) && outcome.success._tag === "Saved"
          ? [{ item: entry.item, model: modelOf(entry), ...outcome.success }]
          : [],
      );
      yield* Effect.forEach(saved, ({ model }) => Analytics.capture(Analytics.Event.SummaryGenerated({ model })), {
        discard: true,
      });
      yield* projector.projectSaved(saved.map(({ item }) => item.repoId));
      yield* embed(saved);
    });

    const flushAll = <E>(manifest: Db.Manifest, answerModel: string, answers: Stream.Stream<Answered, E>) =>
      answers.pipe(
        Stream.groupedWithin(groupRows, groupDeadline),
        Stream.flatMap((group) => Stream.fromIterable(byBytes(group))),
        Stream.mapEffect((group) => flush(manifest, answerModel, group)),
        Stream.runDrain,
      );

    // Keeps a manifest's repos leased while the driver waits on its batch. Each renewal moves the manifest's lease and
    // every repo still holding it in one statement, and is never interrupted halfway, so lease always names the lease
    // the repos hold.
    const renewOnce = Effect.fn("Prefill.renewLease")(function* (manifest: Db.Manifest, lease: Ref.Ref<DateTime.Utc>) {
      const until = DateTime.addDuration(yield* DateTime.now, batchLease);
      const current = yield* Ref.get(lease);
      yield* db.knowledge.extendBatch({ manifest: { ...manifest, leaseUntil: current }, until });
      yield* Ref.set(lease, until);
    });
    // A renewal that fails, such as on a lost connection, is tried again at the next tick rather than end the renewals.
    const renewing = (manifest: Db.Manifest, lease: Ref.Ref<DateTime.Utc>) =>
      renewOnce(manifest, lease).pipe(
        Effect.uninterruptible,
        Effect.catch((error) =>
          Effect.logWarning("Prefill lease renewal failed, trying again at the next tick", {
            manifest: manifest.id,
            error: error._tag,
          }),
        ),
        Effect.delay(leaseRenewal),
        Effect.forever,
      );

    // The answers to a manifest's batch, from the batch ID it recorded when there is one, so a resume never depends on
    // the provider still knowing the request's key. A request is sent only when no batch is recorded or the provider
    // has forgotten it. None leaves the manifest open: nothing about the batch is known to be final.
    const obtain = Effect.fn("Prefill.obtain")(function* (manifest: Db.Manifest, stored: StoredRequest, owed: number) {
      const size = stored.items.length;
      const keepOpen = (step: string, error: AiError) =>
        Effect.logWarning("Prefill batch left open for a later run", {
          manifest: manifest.id,
          step,
          error: error._tag,
        }).pipe(Effect.as(Option.none<Obtained>()));
      if (manifest.providerBatchId !== null) {
        const recorded = yield* Effect.result(batches.collect(manifest.providerBatchId, size));
        if (Result.isFailure(recorded)) return yield* keepOpen("collect", recorded.failure);
        if (recorded.success._tag !== "Unknown") return Option.some(recorded.success);
        if (!options.resendUnknown) {
          stuck.push({
            id: manifest.id,
            requestObject: manifest.requestObject,
            providerBatchId: manifest.providerBatchId,
            reason: "unknown-batch",
          });
          yield* Effect.logError("Prefill provider says it does not know the recorded batch, so it is kept", {
            manifest: manifest.id,
          });
          return Option.none();
        }
        yield* Effect.logWarning("Prefill provider no longer knows the recorded batch, sending its request again", {
          manifest: manifest.id,
        });
      }
      const submitted = yield* Effect.result(batches.submit(stored.request));
      if (Result.isFailure(submitted)) {
        return detached && submitted.failure._tag === "AiRequestFailed"
          ? Option.some<Obtained>({ _tag: "Refused", detail: submitted.failure.detail })
          : yield* keepOpen("submit", submitted.failure);
      }
      if (manifest.providerBatchId !== null && manifest.providerBatchId !== submitted.success) {
        done.repaid += owed;
        yield* Effect.logError("Prefill resend started a new provider batch, so its items are paid for again", {
          manifest: manifest.id,
          items: owed,
        });
      }
      yield* db.knowledge.submittedBatch({ id: manifest.id, providerBatchId: submitted.success });
      if (detached) return Option.none();
      const collected = yield* Effect.result(batches.collect(submitted.success, size));
      if (Result.isFailure(collected)) return yield* keepOpen("collect", collected.failure);
      if (collected.success._tag === "Unknown") {
        return yield* keepOpen(
          "collect",
          new AiRequestFailed({ operation: "generate", model: stored.request.model, detail: "unknown batch" }),
        );
      }
      return Option.some(collected.success);
    });

    // A second batch for the items a first answered badly, under a key of its own. The items' leases move to it, and its
    // request object is stored, in the transaction that writes it, so a crash leaves each item owed by exactly one
    // resumable manifest, and its own bad answers are final.
    const fallback = Effect.fn("Prefill.fallback")(function* (
      parent: Db.Manifest,
      stored: StoredRequest,
      items: ReadonlyArray<Item>,
    ) {
      const request: Batches.BatchRequest = { ...stored.request, prompts: items.map(({ text }) => text), attempt: 2 };
      const until = yield* leaseAfter([parent.leaseUntil]);
      const repoIds = items.map(({ stored: item }) => item.repoId);
      const written = yield* transactions.withTransaction(
        Effect.gen(function* () {
          const child = yield* writeManifest({
            under: "requests",
            adapter: parent.adapter,
            recipe: parent.recipe,
            request,
            items,
            leaseUntil: until,
            retryOf: parent.id,
          });
          if (Option.isNone(child)) return Option.none();
          const moved = yield* db.knowledge.moveLease({ ids: repoIds, from: parent.leaseUntil, to: until });
          return Option.some({ ...child.value, moved });
        }),
      );
      if (Option.isNone(written)) {
        mark(repoIds, "waiting");
        return;
      }
      const { manifest, stored: childStored, moved } = written.value;
      counts.fallbacks++;
      retried.push(...moved);
      // The Worker's summary cap counts these second asks too, and never holds one back.
      if (detached && moved.length > 0) {
        yield* RateLine.reserve(db.rateLines, RateLine.summaryAll, yield* DateTime.now, moved.length, true);
      }
      yield* settle(manifest, childStored, new Set(moved), false);
    });

    // Every item of the manifest that still holds its lease gets an answer, in groups, and the manifest closes once
    // no repo holds it. Items the batch answered badly, other than refusals, go to one fallback batch, and a fallback's
    // own are final.
    const settle: (
      manifest: Db.Manifest,
      stored: StoredRequest,
      open: ReadonlySet<number>,
      resumed: boolean,
    ) => Effect.Effect<void, PrefillAbort> = Effect.fn("Prefill.settle")(function* (manifest, stored, open, resumed) {
      const pending = BatchManifests.itemsOf(stored, open);
      const close = Effect.fn("Prefill.close")(function* (closing: Db.Manifest) {
        if (yield* db.knowledge.closeBatch(closing)) counts.closed++;
      });
      const drop = Effect.fn("Prefill.drop")(function* (unsent: Db.Manifest) {
        if (yield* db.knowledge.dropBatch({ manifest: unsent, owner })) counts.dropped++;
      });
      // A manifest never sent that owes nothing, such as one whose repos another attempt took, is deleted: it paid for
      // nothing, and a Gateway manifest cannot close without a batch.
      if (pending.length === 0 && manifest.providerBatchId === null && manifest.adapter === "gateway-batch") {
        return yield* drop(manifest);
      }
      if (pending.length === 0) return yield* close(manifest);
      // The CLI answers each item with its own call. An item whose first call fails is asked again in a fallback
      // manifest, as a batch item would be, unless the model refused it. A fallback's own failures are final.
      if (manifest.adapter === "claude-code") {
        if (resumed) done.repaid += pending.length;
        yield* db.knowledge.submittedBatch({ id: manifest.id, providerBatchId: null });
        const final = stored.request.attempt !== undefined;
        const again: Array<Item> = [];
        yield* flushAll(
          manifest,
          textGeneration.model,
          Stream.fromIterable(pending).pipe(
            Stream.mapEffect(
              ({ item }) => Effect.map(askDirectly(item, stored.request.reasoning), (answered) => ({ item, answered })),
              {
                concurrency: directConcurrency,
                unordered: true,
              },
            ),
            Stream.filterMap(({ item, answered }) => {
              if (final || !askAgain(answered.answer)) return Result.succeed(answered);
              again.push(item);
              return Result.failVoid;
            }),
          ),
        );
        if (again.length > 0) {
          yield* fallback(
            manifest,
            stored,
            Arr.sort(
              again,
              Order.mapInput(Order.Number, (item: Item) => item.stored.repoId),
            ),
          );
        }
        return yield* close(manifest);
      }
      const lease = yield* Ref.make(manifest.leaseUntil);
      const renewal = yield* Effect.forkChild(renewing(manifest, lease));
      const collected = yield* obtain(manifest, stored, pending.length).pipe(
        Effect.timeoutOption(collectDeadline),
        Effect.map(Option.flatten),
        Effect.ensuring(Fiber.interrupt(renewal)),
      );
      const current: Db.Manifest = { ...manifest, leaseUntil: yield* Ref.get(lease) };
      if (Option.isNone(collected) || collected.value._tag === "Unknown") {
        mark(
          pending.map(({ item }) => item.stored.repoId),
          "waiting",
        );
        return;
      }
      const answerModel = stored.request.model;
      const batch = collected.value;
      const answeredFrom = yield* Clock.currentTimeMillis;
      const results = yield* Effect.forEach(pending, ({ item, index }) =>
        (batch._tag === "Answered"
          ? decode(manifest.id, item, batch.items[index], answerModel)
          : Effect.succeed(
              Result.fail<AiError>(
                new AiRequestFailed({ operation: "generate", model: answerModel, detail: batch.detail }),
              ),
            )
        ).pipe(Effect.map((answer) => ({ item, answer }))),
      );
      const refused = batch._tag === "Refused";
      const final = refused || stored.request.attempt !== undefined;
      const settled = results.flatMap(
        ({ item, answer }): Array<Answered> =>
          final || !askAgain(answer) ? [{ item: item.stored, answer, direct: false }] : [],
      );
      yield* flushAll(current, answerModel, Stream.fromIterable(settled));
      if (settled.length > 0) {
        captures.push({ items: settled.length, seconds: ((yield* Clock.currentTimeMillis) - answeredFrom) / 1000 });
      }
      const again = final ? [] : results.flatMap(({ item, answer }) => (askAgain(answer) ? [item] : []));
      if (again.length > 0) yield* fallback(current, stored, again);
      return yield* refused ? drop(current) : close(current);
    });

    // Readies a manifest a run left open. Its stored request must still hash to its key, so a resend can only ever find
    // the batch it already started. A manifest never sent that has no request is deleted and its leases given back.
    // Any other unreadable one is kept, with its leases, until someone restores the object, and closes once its repos
    // have all moved on. Otherwise its lease, with every repo still holding it, moves 26 hours forward.
    const ready = Effect.fn("Prefill.ready")(function* (manifest: Db.Manifest) {
      const object = yield* blobs.get(manifest.requestObject);
      const stored = Option.flatMap(object, decodeStored);
      const key = Option.isSome(stored) ? yield* Batches.requestKey(stored.value.request) : null;
      if (Option.isNone(stored) || key !== manifest.requestKey) {
        const unsent = Option.isNone(object) && manifest.providerBatchId === null && manifest.state === "prepared";
        if (unsent && (yield* db.knowledge.dropBatch({ manifest, owner }))) {
          counts.dropped++;
          return Option.none();
        }
        const closable = manifest.providerBatchId !== null || manifest.adapter === "claude-code";
        if (closable && (yield* db.knowledge.closeBatch(manifest))) {
          counts.closed++;
          return Option.none();
        }
        const reason = Option.isNone(object) ? "missing" : Option.isNone(stored) ? "unreadable" : "changed";
        stuck.push({
          id: manifest.id,
          requestObject: manifest.requestObject,
          providerBatchId: manifest.providerBatchId,
          reason,
        });
        mark(manifest.repoIds, "waiting");
        yield* Effect.logError("Prefill manifest has no readable request, so it is kept until the object is restored", {
          manifest: manifest.id,
          reason,
          sent: manifest.providerBatchId !== null,
        });
        return Option.none();
      }
      const until = detached ? manifest.leaseUntil : DateTime.addDuration(yield* DateTime.now, batchLease);
      const open = yield* db.knowledge.extendBatch({ manifest, until });
      counts.resumed++;
      return Option.some({ manifest: { ...manifest, leaseUntil: until }, stored: stored.value, open: new Set(open) });
    });

    // Every open manifest's lease moves before any of them waits on its batch, and they all wait at once, each
    // renewing its own lease, so none waits its turn behind slow batches until its lease runs out.
    const resume = Effect.fn("Prefill.resume")(function* (which: (manifest: Db.Manifest) => boolean) {
      const readied = yield* Effect.forEach((yield* db.knowledge.openBatches).filter(which), ready, {
        concurrency: options.concurrency,
      });
      yield* Effect.forEach(
        readied.flatMap(Option.toArray),
        ({ manifest, stored, open }) => settle(manifest, stored, open, true),
        { concurrency: "unbounded", discard: true },
      );
    });

    // Whether a detached run may take a manifest now: it was never sent, or its batch finished. A check that fails leaves
    // the batch for the next run.
    const collectable = (manifest: Db.Manifest) =>
      manifest.providerBatchId === null
        ? Effect.succeed(true)
        : batches.finished(manifest.providerBatchId).pipe(
            Effect.catch((error) =>
              Effect.logWarning("Prefill batch left open for a later run", {
                manifest: manifest.id,
                step: "check",
                error: error._tag,
              }).pipe(Effect.as(false)),
            ),
          );

    // One manifest at a time, so a run holds one request in memory however many are open.
    const resumeDetached = Effect.fn("Prefill.resumeDetached")(function* () {
      for (const manifest of yield* db.knowledge.openBatches) {
        if (manifest.adapter !== options.adapter || BatchManifests.isGathered(manifest)) continue;
        if (!(yield* collectable(manifest))) continue;
        const readied = yield* ready(manifest);
        if (Option.isSome(readied))
          yield* settle(readied.value.manifest, readied.value.stored, readied.value.open, true);
      }
    });

    // Moves the summaries enrichment gathered into one manifest and deletes the ones that held them, in one transaction,
    // so a crash leaves each repo owed by one manifest. Repos gathered under an older recipe or model, or whose stored
    // request is lost, are due again instead. A repo a person's attempt took back is left to that attempt.
    const join = Effect.fn("Prefill.join")(function* () {
      let room = options.chunk;
      const gathered = (yield* db.knowledge.openBatches).filter(BatchManifests.isGathered).filter(({ repoIds }) => {
        room -= repoIds.length;
        return room >= 0;
      });
      if (gathered.length === 0) return;
      const sources = yield* Effect.forEach(gathered, (manifest) =>
        manifest.recipe === summaryRecipe && manifest.model === model
          ? Effect.map(blobs.get(manifest.requestObject), (object) => ({
              manifest,
              stored: Option.flatMap(object, decodeStored),
            }))
          : Effect.succeed({ manifest, stored: Option.none<StoredRequest>() }),
      );
      const until = yield* leaseAfter(gathered.map(({ leaseUntil }) => leaseUntil));
      yield* transactions
        .withTransaction(
          Effect.gen(function* () {
            const items: Array<Item> = [];
            yield* db.knowledge.lockRepos(gathered.flatMap(({ repoIds }) => repoIds));
            for (const { manifest, stored } of sources) {
              if (Option.isSome(stored)) {
                const from = manifest.leaseUntil;
                const moved = yield* db.knowledge.moveLease({ ids: manifest.repoIds, from, to: until });
                items.push(...BatchManifests.itemsOf(stored.value, new Set(moved)).map(({ item }) => item));
              }
              if (!(yield* db.knowledge.dropBatch({ manifest, owner }))) return yield* new PrefillOwnershipLost();
            }
            if (items.length === 0) return;
            const written = yield* writeManifest({
              under: "requests",
              adapter: options.adapter,
              recipe: summaryRecipe,
              request: Summarize.batchRequest(model, items),
              items,
              leaseUntil: until,
              retryOf: null,
            });
            if (Option.isNone(written)) return yield* new KeyHeld({ repos: items.length });
            counts.created++;
          }),
        )
        .pipe(Effect.catchTags({ KeyHeld: keyHeld }));
    });

    // GitHub facts for a chunk: by node ID where Stargrep knows it, and by name otherwise or when the node is gone or
    // private. A repo whose facts GitHub sent in a shape the decoder refuses, or left unanswered even alone, fails alone,
    // and its chunk goes on without it.
    const resolve = Effect.fn("Prefill.resolve")(function* (refs: ReadonlyArray<GitHub.ArchiveRef>) {
      const known = new Map((yield* db.repos.getMany(refs.map((ref) => ref.id))).map((row) => [row.id, row.nodeId]));
      const nodeIds = refs.flatMap((ref) => {
        const nodeId = known.get(ref.id);
        return nodeId === undefined || nodeId === null ? [] : [nodeId];
      });
      const byNode =
        nodeIds.length === 0
          ? { facts: [], invalid: [] }
          : yield* github.repoFacts(nodeIds).pipe(Effect.retry(budgetRetry));
      const invalidNodes = new Set<string>(byNode.invalid);
      const invalidByNode = refs.flatMap((ref): Array<GitHub.Unresolved> => {
        const nodeId = known.get(ref.id);
        return nodeId !== undefined && nodeId !== null && invalidNodes.has(nodeId)
          ? [{ id: ref.id, reason: "invalid" }]
          : [];
      });
      // A repo read by name too would come back in the same shape.
      const settled = new Set<number>([...byNode.facts, ...invalidByNode].map((entry) => entry.id));
      const byName = yield* github
        .resolveRepos(refs.filter((ref) => !settled.has(ref.id)))
        .pipe(Effect.retry(budgetRetry));
      const missed = [...invalidByNode, ...byName.unresolved].filter((entry) => !seen.has(entry.id));
      unresolved.push(...missed);
      const invalid = missed.filter((entry) => entry.reason === "invalid").map((entry) => entry.id);
      if (invalid.length > 0) {
        yield* Effect.logWarning("Prefill skipped repos GitHub sent no usable facts for", { repoIds: invalid });
      }
      mark(invalid, "failed");
      mark(
        missed.map((entry) => entry.id),
        "unresolved",
      );
      const asked = new Set<number>(refs.map((ref) => ref.id));
      return [...byNode.facts.filter((facts) => asked.has(facts.id)), ...byName.facts];
    });

    // Saves the chunk's facts and takes the lease of every repo due, then writes the manifest, in one transaction, so a
    // crash leaves either both or neither. A key an open manifest already holds rolls both back.
    const prepare = Effect.fn("Prefill.prepare")(function* (
      readable: ReadonlyArray<{ readonly facts: RepoFacts; readonly readme: string | null }>,
    ) {
      const now = yield* DateTime.now;
      const until = DateTime.addDuration(now, batchLease);
      const byId = new Map(readable.map((entry) => [entry.facts.id, entry]));
      const prepared = yield* transactions
        .withTransaction(
          Effect.gen(function* () {
            const leases = yield* db.repos.saveFactsAndLease({
              repos: readable.map(({ facts }) => ({
                id: facts.id,
                nodeId: facts.nodeId,
                owner: facts.owner,
                name: facts.name,
                description: facts.description,
                topics: facts.topics,
                language: facts.language,
                license: facts.license,
                homepage: facts.homepage,
                createdAt: facts.createdAt,
                pushedAt: facts.pushedAt,
                archived: facts.archived,
                readmeOid: facts.readme?.oid ?? null,
                ownerType: facts.ownerType,
                ownerAvatarUrl: facts.ownerAvatarUrl,
                stars: facts.stars,
                forks: facts.forks,
              })),
              now,
              until,
              askCurrent: options.askCurrent ?? false,
            });
            const leased = Arr.sort(
              leases.filter((lease) => lease.leased),
              Order.mapInput(Order.Number, (lease: Db.FactsLease) => lease.id),
            );
            const held = leases.filter((lease) => !lease.leased).map((lease) => lease.id);
            if (leased.length === 0) return { held, written: Option.none() };
            const items = leased.flatMap((lease) => {
              const entry = byId.get(lease.id);
              return entry === undefined ? [] : [BatchManifests.itemOf(entry.facts, lease.inputHash, entry.readme)];
            });
            const written = yield* writeManifest({
              under: "requests",
              adapter: options.adapter,
              recipe: summaryRecipe,
              request: Summarize.batchRequest(model, items, options.summaryReasoning),
              items,
              leaseUntil: until,
              retryOf: null,
            });
            if (Option.isNone(written)) return yield* new KeyHeld({ repos: items.length });
            return { held, written };
          }),
        )
        .pipe(
          Effect.catchTags({
            KeyHeld: (error) =>
              Effect.as(keyHeld(error), { held: readable.map(({ facts }) => facts.id), written: Option.none() }),
          }),
        );
      mark(prepared.held, "held");
      return prepared.written;
    });

    // Reads a chunk from GitHub and writes its manifest. Nothing it does before the manifest commits needs undoing, so
    // a failure that can pass runs it again from the start.
    const gather = Effect.fn("Prefill.gather")(function* (refs: ReadonlyArray<GitHub.ArchiveRef>) {
      const done = new Set<number>(
        yield* db.repos.summarized(
          refs.map((ref) => ref.id),
          options.askCurrent ?? false,
        ),
      );
      mark(
        refs.filter((ref) => done.has(ref.id)).map((ref) => ref.id),
        "done",
      );
      const todo = refs.filter((ref) => !done.has(ref.id));
      if (todo.length === 0) return Option.none();
      const facts = yield* resolve(todo);
      const texts = yield* readmes(facts);
      const read = yield* Effect.forEach(
        facts,
        (entry) =>
          readme(entry, texts).pipe(
            Effect.map((text) => Option.some({ facts: entry, readme: text })),
            Effect.catchIf(unreadable, () =>
              Effect.sync(() => {
                mark([entry.id], "unreadable");
                return Option.none();
              }),
            ),
          ),
        { concurrency: readmeConcurrency },
      );
      return yield* prepare(read.flatMap((entry) => Option.toArray(entry)));
    });

    const tryAgain = <A, R>(step: string, attempt: Effect.Effect<A, PrefillAbort, R>) =>
      attempt.pipe(
        Effect.tapError((error) =>
          passing(error)
            ? Effect.logWarning("Prefill chunk failed for a reason that can pass, trying it again", {
                step,
                error: error._tag,
                detail: error.message,
              })
            : Effect.void,
        ),
        Effect.retry({ schedule: chunkRetry, times: chunkRetries, while: passing }),
      );

    // A chunk whose manifest fails to settle for a reason that can pass is resumed the way a later run would resume
    // it, with the fallback it may have opened, so its repos are not left waiting for that run.
    const chunk = Effect.fn("Prefill.chunk")(function* (refs: ReadonlyArray<GitHub.ArchiveRef>) {
      const prepared = yield* tryAgain("gather", gather(refs));
      if (Option.isNone(prepared)) return;
      const { manifest, stored } = prepared.value;
      counts.created++;
      yield* settle(manifest, stored, new Set(manifest.repoIds), false).pipe(
        Effect.catchIf(passing, (error) =>
          tryAgain(
            "settle",
            Effect.logWarning("Prefill manifest failed to settle, resuming it", {
              manifest: manifest.id,
              error: error._tag,
            }).pipe(Effect.andThen(resume((open) => open.id === manifest.id || open.retryOf === manifest.id))),
          ),
        ),
      );
    });

    const work = Effect.gen(function* () {
      if (detached) {
        yield* join();
        yield* resumeDetached();
      } else {
        // The claude CLI adapter has no batch API and may lack the Worker's stored requests, so it leaves those batches.
        const mine = ({ adapter }: Db.Manifest) => options.adapter === "gateway-batch" || adapter === options.adapter;
        yield* resume((manifest) => mine(manifest) && !BatchManifests.isGathered(manifest));
      }
      const sorted = Arr.sort(
        Arr.dedupeWith(options.refs, (a, b) => a.id === b.id),
        Order.mapInput(Order.Number, (ref: GitHub.ArchiveRef) => ref.id),
      );
      yield* Effect.forEach(Arr.chunksOf(sorted, options.chunk), chunk, {
        concurrency: options.concurrency,
        discard: true,
      });
    });

    // The driver holds the prefill for the whole run, so no other driver resumes, drops, or pays for its manifests.
    // A heartbeat that finds the claim taken stops the run.
    const claimed = yield* db.knowledge.claimPrefill({ owner, stale: ownerStale });
    if (!claimed) return yield* new PrefillBusy();
    // A heartbeat that cannot reach the database is tried again at the next tick. Only another driver's claim stops it.
    const heartbeat = Effect.gen(function* () {
      const held = yield* db.knowledge.heartbeatPrefill(owner).pipe(
        Effect.catchTags({
          DbQueryFailed: (error) =>
            Effect.logWarning("Prefill heartbeat failed, trying again", { error: error.reason }).pipe(Effect.as(true)),
          DbRowInvalid: () => Effect.succeed(true),
        }),
      );
      if (!held) return yield* new PrefillOwnershipLost();
    }).pipe(Effect.delay(ownerHeartbeat), Effect.forever);
    yield* Effect.raceFirst(work, heartbeat).pipe(Effect.ensuring(Effect.ignore(db.knowledge.releasePrefill(owner))));
    return reportOf(done);
  });

  return Prefill.of({ run });
});

// The repos the Worker's sweep would summarize next, at most limit, for a run on a developer's machine that clears the
// backlog the daily summary cap leaves, and how many wait in all. The run leases each repo before it asks, as every
// attempt does, so the sweep skips the repos it holds and the run skips the ones the Worker holds.
export const backlog = Effect.fn("Prefill.backlog")(function* (limit: number) {
  const db = yield* Db.Db;
  return {
    waiting: yield* db.repos.summaryBacklog,
    refs: yield* db.repos.pendingSummaries({ now: yield* DateTime.now, limit }),
  };
});

// An open manifest already holds the key a chunk's request hashes to, so the chunk's lease rolls back.
class KeyHeld extends Schema.TaggedError<KeyHeld, { readonly brand: unique symbol }>()("KeyHeld", {
  repos: Schema.Int,
}) {}

export const layer = Layer.effect(Prefill, make);
