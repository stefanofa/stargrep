import * as Batches from "@stargrep/ai/batches";
import { summaryRecipe } from "@stargrep/ai/models";
import * as Summarize from "@stargrep/ai/summarize";
import * as Db from "@stargrep/db";
import type { DbQueryFailed, DbRowInvalid } from "@stargrep/db/errors";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as BatchManifests from "./batch-manifests.ts";
import * as BlobStore from "./blob-store.ts";

// Where enrichment leaves the summaries no person waits for, so the Worker's next Prefill run sends them in one batch.
export class SummaryBatches extends Context.Service<
  SummaryBatches,
  {
    // Moves these repos from the attempt's lease to a batch's, and says whether it did. When it did not, they still hold
    // the attempt's lease and the caller asks about them itself.
    readonly gather: (
      items: ReadonlyArray<BatchManifests.Item>,
      lease: DateTime.Utc,
    ) => Effect.Effect<boolean, DbQueryFailed | DbRowInvalid>;
  }
>()("@stargrep/core/repos/summary-batches/SummaryBatches") {}

export const layer = Layer.effect(
  SummaryBatches,
  Effect.gen(function* () {
    const db = yield* Db.Db;
    const transactions = yield* Db.Transactions;
    const blobs = yield* BlobStore.BlobStore;
    const { model } = yield* Batches.Batches;
    const gather = Effect.fn("SummaryBatches.gather")(
      function* (items: ReadonlyArray<BatchManifests.Item>, lease: DateTime.Utc) {
        if (items.length === 0) return true;
        const until = DateTime.addDuration(yield* DateTime.now, BatchManifests.batchLease);
        return yield* transactions.withTransaction(
          Effect.gen(function* () {
            const written = yield* BatchManifests.write({
              under: "gathered",
              adapter: "gateway-batch",
              recipe: summaryRecipe,
              request: Summarize.batchRequest(model, items),
              items,
              leaseUntil: until,
              retryOf: null,
            });
            if (Option.isNone(written)) return false;
            // Marked deferred like a capped repo, so a library that lists one reads as settled while the batch runs.
            yield* db.repos.defer({ ids: written.value.manifest.repoIds, until: lease, retryAt: until });
            return true;
          }).pipe(Effect.provideService(Db.Db, db), Effect.provideService(BlobStore.BlobStore, blobs)),
        );
      },
      Effect.catchTags({
        BlobStoreFailed: (error) =>
          Effect.logWarning("Summary batch request not stored, asking directly", { operation: error.operation }).pipe(
            Effect.as(false),
          ),
      }),
    );
    return SummaryBatches.of({ gather });
  }),
);

// For tools and for stages whose summaries come from the stand-in: enrichment asks for every summary itself.
export const layerNone = Layer.succeed(
  SummaryBatches,
  SummaryBatches.of({ gather: Effect.fn("SummaryBatches.gather")(() => Effect.succeed(false)) }),
);
