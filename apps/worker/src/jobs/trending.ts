import * as Db from "@stargrep/db";
import * as Cause from "effect/Cause";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import type * as Layer from "effect/Layer";

// Counts what synced developers starred this week and this month, for the trending page.
export const run = <E, R>(runtime: Layer.Layer<Db.Db, E, R>) =>
  Effect.gen(function* () {
    const db = yield* Db.Db;
    const ranked = yield* db.trending.refresh(yield* DateTime.now);
    yield* Effect.logInfo("Trending refreshed", { ranked });
  }).pipe(
    Effect.provide(runtime),
    Effect.catchCauseIf(
      (cause) => !Cause.hasInterruptsOnly(cause),
      (cause) => Effect.logError("Trending refresh failed", { cause }),
    ),
  );
