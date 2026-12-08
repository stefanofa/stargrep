import { Login, RepoId, RepoName } from "@stargrep/github/schemas";
import { KindId } from "@stargrep/knowledge/registry";
import { and, eq, sql } from "drizzle-orm";
import type * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type { DbQueryFailed, DbRowInvalid } from "../errors.ts";
import * as Postgres from "../postgres.ts";
import { NullableTime, rowsDecoder, statements } from "../rows.ts";
import {
  alternativeLists,
  alternatives,
  githubAccounts,
  people,
  peopleStars,
  repoMetrics,
  repoRenames,
  repos,
  stars,
} from "../schema.ts";
import { alternativeRule, auxiliaryKinds } from "./alternative-rule.ts";
import { Repo, repoColumns } from "./repos.ts";

// What a repo page shows and when search engines may index it. A page is indexed once enough synced developers star
// its repo and its alternatives list passes, as the 2026-12 supply study set the strict bar.
export const repoPageRule = {
  stargazers: 8,
  people: 6,
  // A listed person is into a repo once they star this many of it and its alternatives.
  peopleAtLeast: 3,
  // Two repos compare when each lists the other this high.
  mutualPlace: 10,
  indexDevs: alternativeRule.targetDevs,
  indexAlternatives: 8,
} as const;

// Why a page stays out of the index.
export const Weakness = Schema.Literals(["gone", "archived", "kind", "summary", "developers", "alternatives"]);
export type Weakness = typeof Weakness.Type;

// A repo's current address. `renamed` when it was found under a name it held before.
const Address = Schema.Struct({ id: RepoId, owner: Login, name: RepoName, renamed: Schema.Boolean });
export type Address = typeof Address.Type;

const PageRow = Schema.Struct({
  repo: Repo,
  devs: Schema.Int,
  stars: Schema.NullOr(Schema.Int),
  gone: Schema.Boolean,
  refreshedAt: NullableTime,
  passing: Schema.NullOr(Schema.Int),
});

const ListedAlternative = Schema.Struct({
  repo: Repo,
  devs: Schema.Int,
  stars: Schema.NullOr(Schema.Int),
  distance: Schema.Finite,
  sharedDevs: Schema.Int,
  sharedKind: Schema.NullOr(KindId),
  sharedTopics: Schema.Array(Schema.String),
  claims: Schema.Boolean,
  // Each lists the other high, so the two compare.
  mutual: Schema.Boolean,
});
export type ListedAlternative = typeof ListedAlternative.Type;

const Stargazer = Schema.Struct({ login: Login, avatarUrl: Schema.NullOr(Schema.String), listed: Schema.Boolean });
export type Stargazer = typeof Stargazer.Type;

const PersonInto = Schema.Struct({ login: Login, avatarUrl: Schema.NullOr(Schema.String), repos: Schema.Int });
export type PersonInto = typeof PersonInto.Type;

const PageLink = Schema.Struct({
  owner: Login,
  name: RepoName,
  devs: Schema.Int,
  refreshedAt: Schema.DateTimeUtcFromMillis,
});
export type PageLink = typeof PageLink.Type;

export interface RepoPage {
  readonly repo: Repo;
  // How many synced developers star the repo now, and GitHub's count.
  readonly devs: number;
  readonly stars: number | null;
  readonly gone: boolean;
  // When its alternatives were last ranked and how many passed, or none when it gets no list.
  readonly list: Option.Option<{ readonly refreshedAt: DateTime.Utc; readonly passing: number }>;
  readonly alternatives: ReadonlyArray<ListedAlternative>;
  // Listed people first, then other synced developers, the most followed first.
  readonly stargazers: ReadonlyArray<Stargazer>;
  readonly people: ReadonlyArray<PersonInto>;
}

export interface Verdict {
  readonly indexable: boolean;
  readonly alternatives: number;
  readonly weaknesses: ReadonlyArray<Weakness>;
}

// Whether search engines may index the page, and what keeps it out. listed() keeps the same rule in SQL.
export const verdict = (page: RepoPage): Verdict => {
  const passing = Option.match(page.list, { onNone: () => 0, onSome: ({ passing }) => passing });
  const weaknesses: ReadonlyArray<readonly [Weakness, boolean]> = [
    ["gone", page.gone],
    ["archived", page.repo.archived],
    ["kind", page.repo.kind === null || auxiliaryKinds.includes(page.repo.kind)],
    ["summary", page.repo.summary === null],
    ["developers", page.devs < repoPageRule.indexDevs],
    ["alternatives", passing < repoPageRule.indexAlternatives],
  ];
  const found = weaknesses.flatMap(([weakness, holds]) => (holds ? [weakness] : []));
  return { indexable: found.length === 0, alternatives: passing, weaknesses: found };
};

export interface Queries {
  // The repo an address names, in any case: the one that holds the name now, else the one that held it before a
  // rename. Of two that hold it, the one GitHub still serves.
  readonly resolve: (
    owner: string,
    name: string,
  ) => Effect.Effect<Option.Option<Address>, DbQueryFailed | DbRowInvalid>;
  // Records an address GitHub leads to the repo with this ID as a name it held before, and answers the repo's current
  // address. None, and nothing recorded, when Stargrep holds no repo with the ID.
  readonly remember: (
    owner: string,
    name: string,
    id: RepoId,
  ) => Effect.Effect<Option.Option<Address>, DbQueryFailed | DbRowInvalid>;
  readonly page: (id: RepoId) => Effect.Effect<Option.Option<RepoPage>, DbQueryFailed | DbRowInvalid>;
  // The pages verdict indexes, the most starred by synced developers first.
  readonly list: (page: {
    readonly offset: number;
    readonly limit: number;
  }) => Effect.Effect<
    { readonly pages: ReadonlyArray<PageLink>; readonly total: number },
    DbQueryFailed | DbRowInvalid
  >;
}

const decodeAddress = rowsDecoder(Address);
const decodePage = rowsDecoder(PageRow);
const decodeAlternatives = rowsDecoder(ListedAlternative);
const decodeStargazers = rowsDecoder(Stargazer);
const decodePeople = rowsDecoder(PersonInto);
const decodeLinks = rowsDecoder(Schema.Struct({ ...PageLink.fields, total: Schema.Int }));

const aux = sql`${sql.param(auxiliaryKinds)}::knowledge_kind[]`;

export const make = Effect.gen(function* () {
  const { run } = yield* Postgres.Postgres;
  const { query } = statements(run);

  const alternativesOf = (id: RepoId) =>
    run("repoPages.alternatives", (db) =>
      db
        .select({
          repo: repoColumns,
          devs: repos.syncedStargazers,
          stars: repoMetrics.stars,
          distance: alternatives.distance,
          sharedDevs: alternatives.sharedDevs,
          sharedKind: alternatives.sharedKind,
          sharedTopics: alternatives.sharedTopics,
          claims: alternatives.claims,
          mutual: sql<boolean>`${alternatives.place} <= ${repoPageRule.mutualPlace} and exists (
            select from ${alternatives} back
            where back.repo_id = ${alternatives.alternativeId} and back.alternative_id = ${alternatives.repoId}
              and back.place <= ${repoPageRule.mutualPlace})`,
        })
        .from(alternatives)
        .innerJoin(repos, eq(repos.id, alternatives.alternativeId))
        .leftJoin(repoMetrics, eq(repoMetrics.repoId, repos.id))
        .where(and(eq(alternatives.repoId, id), sql`${repos.goneAt} is null and not ${repos.archived}`))
        .orderBy(alternatives.place),
    ).pipe(Effect.flatMap(decodeAlternatives("repoPages.alternatives")));

  // The listed people first, then, while there is room, the other synced developers. The second read runs only for a
  // repo few listed people star, and reads one star row per developer.
  const stargazersOf = Effect.fn("Db.repoPages.stargazers")(function* (id: RepoId) {
    const listed = yield* query(
      "repoPages.stargazers",
      decodeStargazers,
      sql`
        select a.login, a.avatar_url as "avatarUrl", true as listed
        from ${peopleStars} ps join ${people} p on p.account_id = ps.account_id
        join ${githubAccounts} a on a.id = ps.account_id
        where ps.repo_id = ${id}
        order by p.curated desc, a.followers desc nulls last, ps.account_id
        limit ${repoPageRule.stargazers}`,
    );
    if (listed.length === repoPageRule.stargazers) return listed;
    const others = yield* query(
      "repoPages.stargazers",
      decodeStargazers,
      sql`
        select a.login, a.avatar_url as "avatarUrl", false as listed
        from ${stars} s join ${githubAccounts} a on a.id = s.account_id
        where s.repo_id = ${id} and s.unstarred_at is null
          and not exists (select from ${people} p where p.account_id = s.account_id)
        order by a.followers desc nulls last, s.account_id
        limit ${repoPageRule.stargazers - listed.length}`,
    );
    return [...listed, ...others];
  });

  // The listed people who star enough of the repo and its alternatives, by how many for how many they star, so one who
  // stars everything does not lead.
  const peopleInto = (id: RepoId, alternativeIds: ReadonlyArray<RepoId>) =>
    query(
      "repoPages.people",
      decodePeople,
      sql`
        with counted as (
          select account_id, count(*)::int as n from ${peopleStars}
          where repo_id = any(${sql.param([id, ...alternativeIds])}::bigint[])
          group by account_id having count(*) >= ${repoPageRule.peopleAtLeast}
        )
        select a.login, a.avatar_url as "avatarUrl", c.n as repos
        from counted c join ${people} p on p.account_id = c.account_id
        join ${githubAccounts} a on a.id = c.account_id
        order by c.n / sqrt(p.stars) desc, c.account_id
        limit ${repoPageRule.people}`,
    );

  return {
    resolve: (owner, name) =>
      query(
        "repoPages.resolve",
        decodeAddress,
        sql`
          select id::float8 as id, owner, name, renamed from (
            (select r.id, r.owner, r.name, false as renamed, 0 as source, r.gone_at is null as live,
                r.synced_stargazers
              from ${repos} r
              where lower(r.owner) = lower(${owner}) and lower(r.name) = lower(${name})
              order by r.gone_at is null desc, r.synced_stargazers desc, r.id
              limit 1)
            union all
            (select r.id, r.owner, r.name, true, 1, true, 0
              from ${repoRenames} n join ${repos} r on r.id = n.repo_id
              where n.full_name = lower(${owner} || '/' || ${name}))
          ) found
          order by source
          limit 1`,
      ).pipe(Effect.map((rows) => Option.fromNullishOr(rows[0]))),

    remember: (owner, name, id) =>
      query(
        "repoPages.remember",
        decodeAddress,
        sql`
          with held as (select id, owner, name from ${repos} where id = ${id}),
          recorded as (
            insert into ${repoRenames} (full_name, repo_id, renamed_at)
            select lower(${owner} || '/' || ${name}), id, now() from held
            on conflict (full_name) do update set repo_id = excluded.repo_id, renamed_at = excluded.renamed_at
          )
          select id::float8 as id, owner, name, true as renamed from held`,
      ).pipe(Effect.map((rows) => Option.fromNullishOr(rows[0]))),

    page: Effect.fn("Db.repoPages.page")(function* (id) {
      const [row] = yield* run("repoPages.page", (db) =>
        db
          .select({
            repo: repoColumns,
            devs: repos.syncedStargazers,
            stars: repoMetrics.stars,
            gone: sql<boolean>`${repos.goneAt} is not null`,
            refreshedAt: alternativeLists.refreshedAt,
            passing: alternativeLists.passing,
          })
          .from(repos)
          .leftJoin(repoMetrics, eq(repoMetrics.repoId, repos.id))
          .leftJoin(alternativeLists, eq(alternativeLists.repoId, repos.id))
          .where(eq(repos.id, id)),
      ).pipe(Effect.flatMap(decodePage("repoPages.page")));
      if (row === undefined) return Option.none();
      const [listed, stargazers] = yield* Effect.all([alternativesOf(id), stargazersOf(id)], { concurrency: 2 });
      const into = yield* peopleInto(
        id,
        listed.map(({ repo }) => repo.id),
      );
      return Option.some({
        repo: row.repo,
        devs: row.devs,
        stars: row.stars,
        gone: row.gone,
        list:
          row.passing === null || row.refreshedAt === null
            ? Option.none()
            : Option.some({ refreshedAt: row.refreshedAt, passing: row.passing }),
        alternatives: listed,
        stargazers,
        people: into,
      });
    }),

    list: Effect.fn("Db.repoPages.list")(function* ({ offset, limit }) {
      const rows = yield* query(
        "repoPages.list",
        decodeLinks,
        sql`
          select r.owner, r.name, r.synced_stargazers as devs, (extract(epoch from l.refreshed_at) * 1000)::float8 as "refreshedAt",
            count(*) over ()::int as total
          from ${alternativeLists} l join ${repos} r on r.id = l.repo_id
          where l.passing >= ${repoPageRule.indexAlternatives} and r.gone_at is null and not r.archived
            and r.summary is not null and r.synced_stargazers >= ${repoPageRule.indexDevs}
            and r.kinds[1] <> all(${aux})
          order by r.synced_stargazers desc, r.id
          limit ${limit} offset ${offset}`,
      );
      return { pages: rows.map(({ total: _, ...link }) => link), total: rows[0]?.total ?? 0 };
    }),
  } satisfies Queries;
});
