import { expect } from "bun:test";
import type { RepoId } from "@stargrep/github/schemas";
import * as it from "@stargrep/testing";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Db from "../src/db.ts";
import * as TestDatabase from "./database.ts";
import { account, accountId, at, facts, login, model, repoId, starred } from "./fixtures.ts";

const now = at("2026-12-07T04:00:00Z");
const daysAgo = (days: number) => DateTime.formatIso(DateTime.subtract(now, { days }));

const reset = Effect.flatMap(TestDatabase.TestDatabase, (database) =>
  database.query("truncate github_accounts, repos, topics, trending cascade"),
);

// Each of `devs` synced accounts, numbered from `from`, stars the repo that many days before now.
const starredBy = Effect.fn("starredBy")(function* (repo: RepoId, from: number, devs: number, days: number) {
  const db = yield* Db.Db;
  for (let index = from; index < from + devs; index++) {
    const id = accountId(index);
    yield* db.accounts.upsert(account(id, { login: login(`dev-${index}`), followers: 10 }));
    yield* db.stars.upsert({ accountId: id, stars: [starred(repo, daysAgo(days))] });
  }
});

const listed = (page: Option.Option<Db.TrendingPage>) =>
  Option.map(page, ({ repos, topics }) => ({
    repos: repos.map(({ repo, devs }) => [repo.id as number, devs]),
    topics: topics.map(({ topic }) => topic),
  }));

const cases = (test: { readonly effect: it.Tester<Db.Db | TestDatabase.TestDatabase> }) => {
  test.effect("ranks the repos the most synced developers starred in each period, once enough of them did", () =>
    Effect.gen(function* () {
      const db = yield* Db.Db;
      const database = yield* TestDatabase.TestDatabase;
      yield* reset;
      expect(yield* db.trending.page("week")).toEqual(Option.none());

      const [hot, steady, quiet, older, archived] = [repoId(1), repoId(2), repoId(3), repoId(4), repoId(5)];
      for (const id of [hot, steady, quiet]) yield* db.repos.saveFacts({ ...facts(id), topics: ["rust"] });
      for (const id of [older, archived]) yield* db.repos.saveFacts(facts(id));
      yield* database.query("update repos set archived = true where id = $1", [archived]);
      yield* starredBy(hot, 100, 4, 2);
      yield* starredBy(steady, 200, 3, 3);
      yield* starredBy(steady, 210, 3, 20);
      // Two developers are too few to rank, and a star older than a period is not in it.
      yield* starredBy(quiet, 300, 2, 1);
      yield* starredBy(older, 400, 7, 20);
      yield* starredBy(older, 410, 9, 40);
      yield* starredBy(archived, 500, 9, 1);
      yield* database.query("insert into topics (topic, repos, ranked, devs) values ('rust', 40, 20, 30)");

      yield* db.trending.refresh(now);
      // Run again, it writes the same.
      expect(yield* db.trending.refresh(now)).toBe(4);
      expect(listed(yield* db.trending.page("week"))).toEqual(
        Option.some({
          repos: [
            [hot, 4],
            [steady, 3],
          ],
          topics: ["rust"],
        }),
      );
      // The month counts both of steady's weeks, and hot's four developers are under its floor. One repo that carries a
      // topic is not enough for it.
      expect(listed(yield* db.trending.page("month"))).toEqual(
        Option.some({
          repos: [
            [older, 7],
            [steady, 6],
          ],
          topics: [],
        }),
      );
      const week = Option.getOrThrow(yield* db.trending.page("week"));
      expect([DateTime.formatIso(week.since), DateTime.formatIso(week.until)]).toEqual([
        "2026-11-30T04:00:00.000Z",
        "2026-12-07T04:00:00.000Z",
      ]);
    }),
  );
};

it.layer(TestDatabase.layerMemory({ embeddingModel: model }), { timeout: 60_000 })("PGlite trending", cases);
it.layer(TestDatabase.layerNodePostgres({ embeddingModel: model }), { timeout: 60_000 })(
  "node-postgres trending",
  cases,
);
