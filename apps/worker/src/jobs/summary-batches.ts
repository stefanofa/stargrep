import { Prefill } from "@stargrep/core/repos";
import * as Cause from "effect/Cause";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

// Every step is resumable, so a run cut off here loses nothing and the next one goes on.
const timeout = Duration.minutes(10);
// At most this many summaries go out in one batch. The rest wait for the next run.
const batchSize = 100;

// Sends the summaries enrichment gathered in one batch, and saves the answers of every batch that finished.
export const run = <E, R>(runtime: Layer.Layer<Layer.Services<typeof Prefill.layer>, E, R>) =>
  Prefill.Prefill.use((prefill) =>
    prefill.run({ refs: [], adapter: "gateway-batch", chunk: batchSize, concurrency: 1, detached: true }),
  ).pipe(
    Effect.timeout(timeout),
    Effect.flatMap(({ manifests, outcomes }) =>
      Effect.logInfo("Summary batches ran", { ...manifests, stuck: manifests.stuck.length, repos: outcomes.size }),
    ),
    Effect.catchTags({ PrefillBusy: (error) => Effect.logInfo("Summary batches skipped", { reason: error.message }) }),
    Effect.provide(Prefill.layer.pipe(Layer.provide(runtime))),
    Effect.catchCauseIf(
      (cause) => !Cause.hasInterruptsOnly(cause),
      (cause) => Effect.logError("Summary batches failed", { cause }),
    ),
  );
