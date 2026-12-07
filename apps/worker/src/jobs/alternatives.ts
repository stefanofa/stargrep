import * as Db from "@stargrep/db";
import * as Cause from "effect/Cause";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import type * as Layer from "effect/Layer";

// Reads the pool of repos that may be listed as alternatives and ranks the lists due, from embeddings, facets, and
// synced stars alone.
export const run = <E, R>(runtime: Layer.Layer<Db.Db, E, R>) =>
  Effect.gen(function* () {
    const db = yield* Db.Db;
    const refreshed = yield* db.alternatives.refresh(yield* DateTime.now);
    yield* Effect.logInfo("Alternatives refreshed", refreshed);
  }).pipe(
    Effect.provide(runtime),
    Effect.catchCauseIf(
      (cause) => !Cause.hasInterruptsOnly(cause),
      (cause) => Effect.logError("Alternatives refresh failed", { cause }),
    ),
  );
