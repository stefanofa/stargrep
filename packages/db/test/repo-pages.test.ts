import { expect } from "bun:test";
import type { RepoId } from "@stargrep/github/schemas";
import type { KindId } from "@stargrep/knowledge/registry";
import * as it from "@stargrep/testing";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Db from "../src/db.ts";
import * as TestDatabase from "./database.ts";
import { account, accountId, at, embedding, facts, login, model, repoId, repoName, starred } from "./fixtures.ts";
import { summarize } from "./summaries.ts";

const now = at("2026-12-07T00:00:00Z");

const reset = Effect.flatMap(TestDatabase.TestDatabase, (database) =>
  database.query(
    "truncate github_accounts, repos, alternative_pool, alternative_lists, alternatives, repo_renames cascade",
  ),
);

interface Seed {
  readonly id: RepoId;
  readonly owner: string;
  readonly name: string;
  readonly kinds: ReadonlyArray<KindId>;
  // The second weight of the embedding: 0.3 sits about 0.04 from the target, 10 about 0.9.
  readonly away: number;
}

const seed = Effect.fn("seed")(function* ({ id, owner, name, kinds, away }: Seed) {
  const db = yield* Db.Db;
  const database = yield* TestDatabase.TestDatabase;
  const named = { ...facts(id), owner: login(owner), name: repoName(name), topics: ["http", "nodejs"] };
  yield* db.repos.saveFacts(named);
  yield* summarize({ id, readmeOid: null, summary: `${name} serves http`, keywords: [] });
  yield* db.repos.saveEmbedding({
    id,
    owner: named.owner,
    name: named.name,
    keywords: [],
    description: null,
    embedding: embedding({ 0: 1, 1: away }),
    summary: `${name} serves http`,
    readmeOid: null,
  });
  yield* database.query("update repos set kinds = $2::knowledge_kind[], stars = 5000 where id = $1", [id, kinds]);
});

// Synced accounts that star the repos, the later ones more followed.
const starAll = Effect.fn("starAll")(function* (count: number, repos: ReadonlyArray<RepoId>) {
  const db = yield* Db.Db;
  for (let index = 1; index <= count; index++) {
    const id = accountId(index);
    yield* db.accounts.upsert(account(id, { login: login(`dev-${index}`), followers: index }));
    yield* db.stars.upsert({ accountId: id, stars: repos.map((repo) => starred(repo, "2026-11-01T00:00:00Z")) });
  }
});

const express = repoId(1);
const fastify = repoId(2);
const koa = repoId(3);
const awesome = repoId(4);
const bodyParser = repoId(5);
const validator = repoId(6);
const far = repoId(7);
const app = repoId(8);

const seeds: ReadonlyArray<Seed> = [
  { id: express, owner: "expressjs", name: "express", kinds: ["framework"], away: 0 },
  { id: fastify, owner: "fastify", name: "fastify", kinds: ["framework"], away: 0.2 },
  { id: koa, owner: "koajs", name: "koa", kinds: ["library"], away: 0.3 },
  { id: awesome, owner: "sindresorhus", name: "awesome-nodejs", kinds: ["list"], away: 0.1 },
  { id: bodyParser, owner: "expressjs", name: "body-parser", kinds: ["library"], away: 0.1 },
  { id: validator, owner: "validatorjs", name: "express-validator", kinds: ["library"], away: 0.1 },
  { id: far, owner: "far", name: "far", kinds: ["framework"], away: 10 },
  { id: app, owner: "someone", name: "server-app", kinds: ["app"], away: 0.1 },
];

const listed = (page: Option.Option<Db.RepoPage>) =>
  Option.match(page, {
    onNone: () => [],
    onSome: ({ alternatives }) => alternatives.map(({ repo, mutual }): [number, boolean] => [repo.id, mutual]),
  });

const cases = (test: { readonly effect: it.Tester<Db.Db | TestDatabase.TestDatabase> }) => {
  test.effect(
    "lists rivals of the same kind family and leaves out lists, the same owner, namesakes, and far ones",
    () =>
      Effect.gen(function* () {
        const db = yield* Db.Db;
        yield* reset;
        for (const each of seeds) yield* seed(each);
        // Only express and fastify reach the developers a list needs, and the rest have enough to be listed.
        yield* starAll(Db.alternativeRule.targetDevs, [express, fastify]);
        yield* starAll(
          Db.alternativeRule.pool.devs,
          seeds.map(({ id }) => id),
        );

        expect(yield* db.alternatives.refresh(now)).toEqual({ pool: 7, pruned: 0, ranked: 2 });
        const page = yield* db.repoPages.page(express);
        expect(listed(page)).toEqual([
          [fastify, true],
          [koa, false],
        ]);
        const [first] = Option.getOrThrow(page).alternatives;
        expect([first?.sharedDevs, first?.sharedKind, first?.sharedTopics, first?.claims]).toEqual([
          Db.alternativeRule.targetDevs,
          "framework",
          ["http", "nodejs"],
          false,
        ]);
        // fastify's list keeps express's own namesake and its owner's other repo, which express's leaves out.
        expect(listed(yield* db.repoPages.page(fastify))).toEqual([
          [express, true],
          [koa, false],
          [bodyParser, false],
          [validator, false],
        ]);

        // A list is ranked again only once it is old.
        expect((yield* db.alternatives.refresh(now)).ranked).toBe(0);
        const later = DateTime.addDuration(now, Duration.days(8));
        expect((yield* db.alternatives.refresh(later)).ranked).toBe(2);
      }),
  );

  test.effect(
    "finds a repo by its address in any case, and by a name it held before a rename or GitHub led to it",
    () =>
      Effect.gen(function* () {
        const db = yield* Db.Db;
        yield* reset;
        yield* seed(seeds[0] as Seed);
        const address = { id: express, owner: login("expressjs"), name: repoName("express"), renamed: false };
        expect(yield* db.repoPages.resolve("ExpressJS", "EXPRESS")).toEqual(Option.some(address));

        yield* db.repos.saveFacts({ ...facts(express), owner: login("expressjs"), name: repoName("Express5") });
        expect([
          yield* db.repoPages.resolve("expressjs", "express"),
          yield* db.repoPages.resolve("expressjs", "express5"),
          yield* db.repoPages.resolve("expressjs", "koa"),
        ]).toEqual([
          Option.some({ ...address, name: repoName("Express5"), renamed: true }),
          Option.some({ ...address, name: repoName("Express5") }),
          Option.none(),
        ]);

        // An address GitHub leads to a held repo is remembered. One that leads to a repo Stargrep lacks is not.
        expect([
          yield* db.repoPages.remember("visionmedia", "express", express),
          yield* db.repoPages.remember("someone", "else", repoId(99)),
          yield* db.repoPages.resolve("VisionMedia", "Express"),
          yield* db.repoPages.resolve("someone", "else"),
        ]).toEqual([
          Option.some({ ...address, name: repoName("Express5"), renamed: true }),
          Option.none(),
          Option.some({ ...address, name: repoName("Express5"), renamed: true }),
          Option.none(),
        ]);
      }),
  );

  test.effect("names the most followed developers who star a repo and indexes only a page that passes", () =>
    Effect.gen(function* () {
      const db = yield* Db.Db;
      const database = yield* TestDatabase.TestDatabase;
      yield* reset;
      for (const each of seeds.slice(0, 3)) yield* seed(each);
      yield* starAll(Db.alternativeRule.targetDevs, [express, fastify, koa]);
      yield* db.alternatives.refresh(now);

      const page = Option.getOrThrow(yield* db.repoPages.page(express));
      expect([page.devs, page.stargazers.map(({ login }) => login).slice(0, 2), page.stargazers.length]).toEqual([
        Db.alternativeRule.targetDevs,
        [login("dev-50"), login("dev-49")],
        Db.repoPageRule.stargazers,
      ]);
      expect(Db.verdict(page)).toEqual({ indexable: false, alternatives: 2, weaknesses: ["alternatives"] });
      expect(yield* db.repoPages.list({ offset: 0, limit: 10 })).toEqual({ pages: [], total: 0 });

      yield* database.query("update alternative_lists set passing = $1 where repo_id = $2", [
        Db.repoPageRule.indexAlternatives,
        express,
      ]);
      const passing = Option.getOrThrow(yield* db.repoPages.page(express));
      expect(Db.verdict(passing).indexable).toBe(true);
      expect(yield* db.repoPages.list({ offset: 0, limit: 10 })).toEqual({
        pages: [
          {
            owner: login("expressjs"),
            name: repoName("express"),
            devs: Db.alternativeRule.targetDevs,
            refreshedAt: now,
          },
        ],
        total: 1,
      });
    }),
  );
};

it.layer(TestDatabase.layerMemory({ embeddingModel: model }), { timeout: 120_000 })("PGlite repo pages", cases);
it.layer(TestDatabase.layerNodePostgres({ embeddingModel: model }), { timeout: 120_000 })(
  "node-postgres repo pages",
  cases,
);
