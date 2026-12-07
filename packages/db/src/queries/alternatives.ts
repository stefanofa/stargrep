import { RepoId } from "@stargrep/github/schemas";
import { KindId, StatusId } from "@stargrep/knowledge/registry";
import { type SQL, sql } from "drizzle-orm";
import * as Arr from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import type { EmbeddingModelId } from "../embedding.ts";
import type { DbQueryFailed, DbRowInvalid, Operation } from "../errors.ts";
import * as Postgres from "../postgres.ts";
import { json, rowsDecoder, statements, timeParam } from "../rows.ts";
import {
  alternativeLists,
  alternativePool,
  alternatives,
  repoFacets,
  repoMetrics,
  repos,
  similarCandidates,
  stars,
} from "../schema.ts";
import {
  alternativeRule,
  auxiliaryKinds,
  type Candidate,
  judge,
  type Named,
  nameKeys,
  nothingNamed,
  type PoolRepo,
  type Ranked,
  rank,
} from "./alternative-rule.ts";

// How the refresh spreads its work. Every statement stays well under the long statement limit: the pool is read in
// `poolChunks` ranges of repo IDs, as poolRanges draws them, and the due repos are ranked in batches of `batch`. On a
// branch of prod in 2026-12 a range took 2 to 12 s and a batch 16 to 30 s, most of it the 3.9 million exact distances
// from 100 repos to the 38,641 in the pool. A list is ranked again once it is `every` old, and a run ranks at most
// `perRun`, so a night takes about 8 minutes of the 15 a daily cron may run, and each of the 11,565 lists is ranked
// again about every 8 days.
export const alternativeRefresh = {
  poolChunks: 32,
  batch: 100,
  perRun: 1500,
  every: Duration.days(7),
} as const;

// The ranges of repo IDs the pool is read in, each from its first ID up to but not including its second, covering 0
// through `max`. IDs grow with time and old repos hold most stars, so the ranges widen geometrically from a thousandth
// of the largest ID. On prod in 2026-12 none held more than 5% of current stars, where equal ranges put 35% in the first.
export const poolRanges = (max: number, count: number): ReadonlyArray<readonly [number, number]> => {
  const end = max + 1;
  const ratio = 1000 ** (1 / (count - 1));
  const inner = Array.from({ length: count - 1 }, (_, index) => Math.ceil((end / 1000) * ratio ** index));
  const edges = [...new Set([0, ...inner, end])];
  return edges.slice(1).map((to, index) => [edges[index] ?? 0, to] as const);
};

export interface Refreshed {
  readonly pool: number;
  readonly pruned: number;
  readonly ranked: number;
}

export interface Queries {
  // Reads the pool of repos that may be listed, drops the lists of repos that no longer get one, and ranks the
  // alternatives of the repos due: never ranked first, then the oldest.
  readonly refresh: (now: DateTime.Utc) => Effect.Effect<Refreshed, DbQueryFailed | DbRowInvalid>;
}

const PoolRow = Schema.Struct({
  id: RepoId,
  owner: Schema.String,
  name: Schema.String,
  kinds: Schema.Array(KindId),
  statuses: Schema.Array(StatusId),
  topics: Schema.Array(Schema.String),
  devs: Schema.Int,
  uses: Schema.Array(Schema.Finite),
  claims: Schema.Array(Schema.Finite),
});
const NearRow = Schema.Struct({ ...PoolRow.fields, target: RepoId, distance: Schema.Finite });
const decodePool = rowsDecoder(PoolRow);
const decodeNear = rowsDecoder(NearRow);
const decodeIds = rowsDecoder(Schema.Struct({ id: RepoId }));
const decodeCount = rowsDecoder(Schema.Struct({ count: Schema.Int }));
const decodeNamed = rowsDecoder(
  Schema.Struct({ key: Schema.String, members: Schema.Array(Schema.Finite), comparisons: Schema.Array(Schema.Finite) }),
);
const decodeMaxId = rowsDecoder(Schema.Struct({ max: Schema.NullOr(Schema.Finite) }));

const poolColumns = (p: SQL) => sql`
  ${p}.repo_id::float8 as id, ${p}.owner, ${p}.name, ${p}.kinds::text[] as kinds, ${p}.statuses::text[] as statuses,
  ${p}.topics, ${p}.devs, ${p}.uses::float8[] as uses, ${p}.claims::float8[] as claims`;

// The pool's repos with IDs in [from, to): those with a summary and an embedding of the configured model that GitHub
// still serves and that aren't archived, as similar_candidates holds them, which enough synced developers and GitHub
// stars back and whose primary kind is not auxiliary. A row is written only when it changed.
const fillPool = (model: EmbeddingModelId, from: number, to: number) => sql`
  with fans as (
    select repo_id, count(*)::int as devs from ${stars}
    where unstarred_at is null and repo_id >= ${from} and repo_id < ${to}
    group by repo_id having count(*) >= ${alternativeRule.pool.devs}
  ),
  wanted as (
    select f.repo_id, c.embedding, r.owner, r.name, r.kinds, r.statuses,
      array(select jsonb_array_elements_text(case when jsonb_typeof(r.topics) = 'array' then r.topics else '[]' end))
        as topics,
      f.devs, coalesce(m.stars, r.stars) as stars,
      coalesce(x.for_subjects || x.built_with, '{}') as uses, coalesce(x.alternative_to, '{}') as claims
    from fans f
    join ${similarCandidates} c on c.repo_id = f.repo_id
    join ${repos} r on r.id = f.repo_id
    left join ${repoMetrics} m on m.repo_id = f.repo_id
    left join ${repoFacets} x on x.repo_id = f.repo_id
    where r.embedding_model = ${model} and r.summary is not null and r.gone_at is null and not r.archived
      and coalesce(m.stars, r.stars, 0) >= ${alternativeRule.pool.stars}
      and coalesce(r.kinds[1] <> all(${sql.param(auxiliaryKinds)}::knowledge_kind[]), true)
  ),
  removed as (
    delete from ${alternativePool} p
    where p.repo_id >= ${from} and p.repo_id < ${to} and p.repo_id not in (select repo_id from wanted)
  ),
  written as (
    insert into ${alternativePool} (repo_id, embedding, owner, name, kinds, statuses, topics, devs, stars, uses, claims)
    select * from wanted
    on conflict (repo_id) do update set embedding = excluded.embedding, owner = excluded.owner, name = excluded.name,
      kinds = excluded.kinds, statuses = excluded.statuses, topics = excluded.topics, devs = excluded.devs,
      stars = excluded.stars, uses = excluded.uses, claims = excluded.claims
    where (alternative_pool.embedding, alternative_pool.owner, alternative_pool.name, alternative_pool.kinds,
        alternative_pool.statuses, alternative_pool.topics, alternative_pool.devs, alternative_pool.stars,
        alternative_pool.uses, alternative_pool.claims)
      is distinct from (excluded.embedding, excluded.owner, excluded.name, excluded.kinds, excluded.statuses,
        excluded.topics, excluded.devs, excluded.stars, excluded.uses, excluded.claims)
  )
  select count(*)::int as count from wanted`;

// A repo gets a list while it is in the pool with enough developers, so a list whose repo left drops with its rows.
const prune = sql`
  with dropped as (
    delete from ${alternativeLists} l
    where not exists (
      select from ${alternativePool} p where p.repo_id = l.repo_id and p.devs >= ${alternativeRule.targetDevs}
    )
    returning l.repo_id
  ),
  rows as (delete from ${alternatives} a using dropped d where a.repo_id = d.repo_id)
  select count(*)::int as count from dropped`;

const due = (before: DateTime.Utc) => sql`
  select p.repo_id::float8 as id
  from ${alternativePool} p left join ${alternativeLists} l on l.repo_id = p.repo_id
  where p.devs >= ${alternativeRule.targetDevs} and (l.refreshed_at is null or l.refreshed_at < ${timeParam(before)})
  order by l.refreshed_at nulls first, p.devs desc, p.repo_id
  limit ${alternativeRefresh.perRun}`;

const ids = (repoIds: ReadonlyArray<RepoId>) => sql`${sql.param(repoIds)}::bigint[]`;

// Every pool repo within reach of each target, by an exact scan of the pool, which a batch reads from memory.
const near = (targets: ReadonlyArray<RepoId>) => sql`
  select t.repo_id::float8 as target, (a.embedding <=> t.embedding)::float8 as distance, ${poolColumns(sql`a`)}
  from ${alternativePool} t join ${alternativePool} a on a.repo_id <> t.repo_id
  where t.repo_id = any(${ids(targets)}) and (a.embedding <=> t.embedding) <= ${alternativeRule.distance}`;

// The subject origins each label key names, read without spaces: those a filter on its subjects matches, and those a
// comparison does. Comparing keys without spaces scans every label, about 3 s for a batch's names on a branch of prod.
const spellings = (keys: ReadonlyArray<string>) => sql`
  select replace(l.key, ' ', '') as key,
    coalesce(array_agg(distinct m.origin_id::float8) filter (where not m.comparison), '{}') as members,
    coalesce(array_agg(distinct m.origin_id::float8) filter (where m.comparison), '{}') as comparisons
  from knowledge_labels l join subject_matches m on m.subject_id = l.subject_id
  where l.namespace = 'public' and replace(l.key, ' ', '') = any(${sql.param(keys)}::text[])
  group by 1`;

interface Listed {
  readonly target: PoolRepo;
  readonly ranked: Ranked;
}

// Replaces each target's list with the one ranked, counting the synced developers who star both of each pair, and
// stamps the list.
const write = (listed: ReadonlyArray<Listed>, now: DateTime.Utc) => {
  const kept = listed.flatMap(({ target, ranked }) =>
    ranked.kept.map((alternative) => ({
      repo_id: target.id,
      alternative_id: alternative.candidate.id,
      place: alternative.place,
      distance: alternative.candidate.distance,
      shared_kind: alternative.sharedKind,
      shared_topics: alternative.sharedTopics,
      claims: alternative.claims,
    })),
  );
  const lists = listed.map(({ target, ranked }) => ({ repo_id: target.id, passing: ranked.passing }));
  return sql`
    with kept as (
      select * from jsonb_to_recordset(${json(kept)}) as k (repo_id bigint, alternative_id bigint, place smallint,
        distance float8, shared_kind knowledge_kind, shared_topics text[], claims boolean)
    ),
    lists as (select * from jsonb_to_recordset(${json(lists)}) as l (repo_id bigint, passing integer)),
    counted as (
      select k.*, (
        select count(*) from ${stars} a
        join ${stars} b on b.account_id = a.account_id and b.repo_id = k.alternative_id and b.unstarred_at is null
        where a.repo_id = k.repo_id and a.unstarred_at is null
      )::int as shared_devs
      from kept k
    ),
    removed as (
      delete from ${alternatives} a using lists l
      where a.repo_id = l.repo_id
        and not exists (select from kept k where k.repo_id = a.repo_id and k.alternative_id = a.alternative_id)
    ),
    written as (
      insert into ${alternatives} (repo_id, alternative_id, place, distance, shared_devs, shared_kind, shared_topics,
        claims)
      select repo_id, alternative_id, place, distance, shared_devs, shared_kind, shared_topics, claims from counted
      on conflict (repo_id, alternative_id) do update set place = excluded.place, distance = excluded.distance,
        shared_devs = excluded.shared_devs, shared_kind = excluded.shared_kind,
        shared_topics = excluded.shared_topics, claims = excluded.claims
    ),
    stamped as (
      insert into ${alternativeLists} (repo_id, refreshed_at, passing)
      select repo_id, ${timeParam(now)}, passing from lists
      on conflict (repo_id) do update set refreshed_at = excluded.refreshed_at, passing = excluded.passing
    )
    select count(*)::int as count from lists`;
};

const union = (named: ReadonlyArray<Named | undefined>): Named => {
  const found = named.filter((each) => each !== undefined);
  return found.length === 0
    ? nothingNamed
    : {
        members: new Set(found.flatMap(({ members }) => [...members])),
        comparisons: new Set(found.flatMap(({ comparisons }) => [...comparisons])),
      };
};

// Logs how long a step of the refresh took, so a step nearing the long statement limit shows before it fails.
const step = <A, E, R>(name: string, effect: Effect.Effect<A, E, R>) =>
  Effect.timed(effect).pipe(
    Effect.tap(([took]) =>
      Effect.logInfo("Alternatives refresh step", { step: name, millis: Duration.toMillis(took) }),
    ),
    Effect.map(([, result]) => result),
  );

export const make = Effect.fn("Db.alternatives.make")(function* (model: EmbeddingModelId) {
  const { run, withLongTimeout } = yield* Postgres.Postgres;
  const { query } = statements(run);
  const count = (operation: Operation, statement: SQL) =>
    withLongTimeout(query(operation, decodeCount, statement)).pipe(Effect.map((rows) => rows[0]?.count ?? 0));

  const readPool = Effect.gen(function* () {
    const [top] = yield* query("alternatives.pool", decodeMaxId, sql`select max(id)::float8 as max from ${repos}`);
    let read = 0;
    for (const [from, to] of poolRanges(top?.max ?? 0, alternativeRefresh.poolChunks))
      read += yield* step("pool", count("alternatives.pool", fillPool(model, from, to)));
    return read;
  });

  // Ranks one batch: the scan, then the rules that read the repos alone, then the names the survivors spell, then the
  // rest of the rules and the order.
  const rankBatch = Effect.fn("Db.alternatives.rankBatch")(function* (batch: ReadonlyArray<RepoId>, now: DateTime.Utc) {
    const [targets, found] = yield* withLongTimeout(
      Effect.all([
        query(
          "alternatives.near",
          decodePool,
          sql`select ${poolColumns(sql`p`)} from ${alternativePool} p
            where p.repo_id = any(${ids(batch)})`,
        ),
        query("alternatives.near", decodeNear, near(batch)),
      ]),
    );
    const byTarget = Arr.groupBy(found, ({ target }) => String(target));
    const screened = targets.map((target) => ({
      target,
      survivors: (byTarget[String(target.id)] ?? []).filter((candidate) => judge(target, candidate) === null),
    }));
    const keys = [
      ...new Set(
        screened.flatMap(({ target, survivors }) =>
          [target.name, ...survivors.map(({ name }) => name)].flatMap(nameKeys),
        ),
      ),
    ];
    const named = keys.length === 0 ? [] : yield* query("alternatives.names", decodeNamed, spellings(keys));
    const byKey = new Map(
      named.map(({ key, members, comparisons }) => [
        key,
        { members: new Set(members), comparisons: new Set(comparisons) },
      ]),
    );
    const spelled = (name: string) => union(nameKeys(name).map((key) => byKey.get(key)));
    const listed = screened.map(({ target, survivors }) => ({
      target,
      ranked: rank(target, survivors satisfies ReadonlyArray<Candidate>, spelled),
    }));
    return yield* count("alternatives.write", write(listed, now));
  });

  return {
    refresh: Effect.fn("Db.alternatives.refresh")(function* (now) {
      const pool = yield* readPool;
      const pruned = yield* step("pruned", count("alternatives.prune", prune));
      const dueIds = yield* step(
        "due",
        withLongTimeout(
          query("alternatives.due", decodeIds, due(DateTime.subtractDuration(now, alternativeRefresh.every))),
        ),
      );
      let ranked = 0;
      for (const batch of Arr.chunksOf(
        dueIds.map(({ id }) => id),
        alternativeRefresh.batch,
      ))
        ranked += yield* step("batch", rankBatch(batch, now));
      return { pool, pruned, ranked };
    }),
  } satisfies Queries;
});
