import { expect } from "bun:test";
import * as Batches from "@stargrep/ai/batches";
import { AiRequestFailed } from "@stargrep/ai/errors";
import * as Analytics from "@stargrep/analytics/analytics";
import * as Db from "@stargrep/db";
import { RepoNodeId } from "@stargrep/github/schemas";
import * as it from "@stargrep/testing";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as TestClock from "effect/testing/TestClock";
import * as RateLine from "../limits/rate-line.ts";
import * as EnrichQueue from "./enrich-queue.ts";
import * as EnrichRepo from "./enrich-repo.ts";
import * as EnrichRetry from "./enrich-retry.ts";
import { adapters, askedFor, fixture, query, range, ref, runWith, tally } from "./prefill.fixture.ts";
import * as Prefill from "./prefill.ts";

// The Worker's background summaries, from the enrichment that gathers them to the hourly run that sends and collects
// them, through the same consumer service, sweep, and driver the deployed Worker runs.

const enrich = (ids: ReadonlyArray<number>, background: boolean) =>
  EnrichRepo.EnrichRepo.use((enricher) =>
    enricher.enrichRepos(
      ids.map((n) => ref(n).id),
      { background },
    ),
  ).pipe(Effect.map((outcomes) => outcomes.map((outcome) => outcome._tag)));

const hourly = runWith([], { detached: true, chunk: 100, concurrency: 1 });

const swept = Effect.gen(function* () {
  const queue = EnrichQueue.layerMemory();
  yield* EnrichRetry.sweep().pipe(Effect.provide(queue.layer));
  return queue.sent.map(({ repoId, background }) => [Number(repoId), background ?? false]);
});

const rows = (ids: ReadonlyArray<number>) =>
  query(
    `select id::int, homepage is null and license = 'MIT' as facts, embedding_source as embedded, summary is not null as summarized,
       summary_deferred as deferred, enrich_retry_at is not null as held, enrich_failures as failures
     from repos where id = any($1::bigint[]) order by id`,
    [ids],
  );

// A repo a library shows as read, whose summary an older recipe made.
const readBefore = (id: number) =>
  query(
    `update repos set summary = 's', summary_recipe = 0, embedding = array_fill(1, array[1024])::halfvec,
       embedding_model = 'fake/hash-embedding', embedding_source = 'summary' where id = $1`,
    [id],
  );

for (const [adapter, database] of adapters) {
  const f = fixture();
  const seed = (ids: ReadonlyArray<number>) => {
    f.seed(ids);
    return Effect.gen(function* () {
      const db = yield* Db.Db;
      f.batches.control.running = false;
      f.batches.control.collecting = undefined;
      f.batches.paid.length = 0;
      f.batches.submissions.length = 0;
      // Each case starts with no manifest open and nothing due but its own repos.
      yield* query("truncate extraction_batches, repos, rate_lines cascade");
      yield* db.repos.upsertRefs(ids.map((n) => ({ ...ref(n), nodeId: RepoNodeId.make(`R_${n}`) })));
    });
  };

  it.layer(f.layer(database), { timeout: 60_000, testTimeout: 60_000 })(`summary batches on ${adapter}`, (it) => {
    it.effect("sends what several attempts gathered as one batch and saves it once the batch finished", () =>
      Effect.gen(function* () {
        const ids = range(1, 5);
        yield* seed(ids);
        expect(yield* enrich([1, 2], true)).toEqual(["Batched", "Batched"]);
        expect(yield* enrich([3, 4], true)).toEqual(["Batched", "Batched"]);
        // The repo's facts and metadata embedding land now, and the sweep does not ask about it again while it waits.
        const waiting = {
          facts: true,
          embedded: "metadata",
          summarized: false,
          deferred: true,
          held: true,
          failures: 0,
        };
        expect(yield* rows([1, 2, 3, 4])).toEqual([1, 2, 3, 4].map((id) => ({ id, ...waiting })));
        expect(yield* swept).toEqual([[5, false]]);
        // A person's import takes a repo back while it is only gathered, and waits for it once its batch is sent.
        expect(yield* enrich([1, 5], false)).toEqual(["Summarized", "Summarized"]);
        expect(askedFor(f.asked, ids)).toHaveLength(2);

        f.batches.control.running = true;
        expect((yield* hourly).manifests).toMatchObject({ created: 1, closed: 0 });
        expect(f.batches.submissions).toHaveLength(1);
        expect(f.batches.paid).toHaveLength(3);
        expect(yield* rows([2, 3, 4])).toEqual([2, 3, 4].map((id) => ({ id, ...waiting })));
        expect(yield* enrich([2], false)).toEqual(["Backoff"]);

        yield* TestClock.adjust("1 hour");
        expect(yield* hourly).toMatchObject({ manifests: { resumed: 0, closed: 0 } });
        // The claude CLI adapter cannot collect a batch, so it leaves the Worker's alone.
        const cli = yield* runWith([], { adapter: "claude-code" });
        expect(cli.manifests).toMatchObject({ resumed: 0, dropped: 0, closed: 0 });
        f.batches.control.running = false;
        yield* TestClock.adjust("1 hour");
        const analytics = Analytics.layerMemory();
        const collected = yield* hourly.pipe(Effect.provide(analytics.layer));
        expect(tally(collected)).toEqual({ saved: 3 });
        expect(
          analytics.captured.filter(({ event }) => event._tag === "ModelCall" && event.purpose === "summary"),
        ).toHaveLength(3);
        expect(collected.manifests).toMatchObject({ closed: 1, stuck: [] });
        const read = { facts: true, embedded: "summary", summarized: true, deferred: false, held: false, failures: 0 };
        expect(yield* rows([1, 2, 3, 4])).toEqual([1, 2, 3, 4].map((id) => ({ id, ...read })));
        expect(f.batches.submissions).toHaveLength(1);
        expect(askedFor(f.asked, ids)).toHaveLength(2);
        expect(yield* query("select count(*)::int as open from extraction_batches where state <> 'captured'")).toEqual([
          { open: 0 },
        ]);
      }),
    );

    it.effect("pays once for a batch whose ID a crash lost, whatever was gathered since", () =>
      Effect.gen(function* () {
        const db = yield* Db.Db;
        yield* seed(range(11, 4));
        yield* enrich([11, 12], true);
        const crashing = Layer.succeed(
          Db.Db,
          Db.Db.of({ ...db, knowledge: { ...db.knowledge, submittedBatch: () => Effect.die("crashed") } }),
        );
        const crashed = yield* Effect.exit(
          hourly.pipe(Effect.provide(Layer.fresh(Prefill.layer).pipe(Layer.provide(crashing)))),
        );
        expect(crashed._tag).toBe("Failure");
        expect(f.batches.paid).toHaveLength(2);
        yield* enrich([13, 14], true);

        yield* hourly;
        expect(tally(yield* hourly)).toEqual({ saved: 4 });
        expect(f.batches.paid).toHaveLength(4);
        expect(f.batches.submissions.map(({ replayed }) => replayed)).toEqual([false, true, false]);
      }),
    );

    it.effect("asks directly for the repos of a batch that failed, whose request would only replay the failure", () =>
      Effect.gen(function* () {
        const db = yield* Db.Db;
        yield* seed([21, 22]);
        yield* readBefore(22);
        yield* enrich([21, 22], true);
        yield* hourly;
        f.batches.control.collecting = () => Effect.succeed(Batches.Collected.Failed({ detail: "batch failed" }));
        // The failed batch's items are asked once more in a batch of their own, which fails too.
        expect((yield* hourly).manifests).toMatchObject({ fallbacks: 1 });
        // Two units for the batch and two for its fallback.
        const owed = yield* db.rateLines.wait(RateLine.summaryAll.key, yield* DateTime.now, Duration.zero);
        expect(owed).toEqual(RateLine.durationOf(RateLine.summaryAll.rate, 4));
        expect(tally(yield* hourly)).toEqual({ failed: 2 });
        yield* TestClock.adjust("10 minutes");
        expect((yield* swept).toSorted()).toEqual([
          [21, false],
          [22, false],
        ]);
        expect(yield* enrich([21, 22], false)).toEqual(["Summarized", "Summarized"]);
      }),
    );

    it.effect("asks directly for the repos of a batch the provider refuses", () =>
      Effect.gen(function* () {
        const batches = yield* Batches.Batches;
        yield* seed([41, 42]);
        yield* readBefore(42);
        yield* enrich([41, 42], true);
        const refusing = Layer.succeed(
          Batches.Batches,
          Batches.Batches.of({
            ...batches,
            submit: () =>
              Effect.fail(new AiRequestFailed({ operation: "generate", model: batches.model, detail: "status 400" })),
          }),
        );
        const refused = yield* hourly.pipe(Effect.provide(Layer.fresh(Prefill.layer).pipe(Layer.provide(refusing))));
        expect(tally(refused)).toEqual({ failed: 2 });
        expect(refused.manifests).toMatchObject({ created: 1, dropped: 1, closed: 0, fallbacks: 0 });
        yield* TestClock.adjust("10 minutes");
        expect((yield* swept).toSorted()).toEqual([
          [41, false],
          [42, false],
        ]);
        expect(yield* enrich([41, 42], false)).toEqual(["Summarized", "Summarized"]);
      }),
    );

    it.effect("makes the repos of a batch the provider forgot due again, for the next batch", () =>
      Effect.gen(function* () {
        const due = [
          [23, true],
          [24, true],
        ];
        yield* seed([23, 24]);
        expect(yield* enrich([23, 24], true)).toEqual(["Batched", "Batched"]);
        yield* hourly;
        f.batches.control.collecting = (batchId) => Effect.succeed(Batches.Collected.Unknown({ batchId }));
        yield* TestClock.adjust("25 hours");
        expect((yield* hourly).manifests.stuck).toMatchObject([{ reason: "unknown-batch" }]);
        expect(yield* swept).toEqual([]);
        yield* TestClock.adjust("61 minutes");
        expect(yield* swept).toEqual(due);
        expect([yield* enrich([23], true), yield* enrich([24], true)]).toEqual([["Batched"], ["Batched"]]);
        f.batches.control.collecting = undefined;
        f.batches.forgetKeys();
        // The forgotten batch's manifest holds the same request's key until this run finds it owes nothing.
        expect((yield* hourly).manifests).toMatchObject({ created: 0, closed: 1 });
        yield* hourly;
        expect(tally(yield* hourly)).toEqual({ saved: 2 });
      }),
    );

    it.effect("gathers only what the daily summary cap allows", () =>
      Effect.gen(function* () {
        const db = yield* Db.Db;
        yield* seed([31, 32]);
        yield* RateLine.reserve(db.rateLines, RateLine.summaryAll, yield* DateTime.now, RateLine.summariesPerDay - 1);
        expect(yield* enrich([31, 32], true)).toEqual(["Batched", "Capped"]);
        // A person's import of the gathered repo spends the unit it already took.
        expect(yield* enrich([31], false)).toEqual(["Summarized"]);
        yield* hourly;
        expect(f.batches.paid).toHaveLength(0);
      }),
    );
  });
}
