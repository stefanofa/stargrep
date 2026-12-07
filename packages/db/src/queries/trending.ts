import { sql } from "drizzle-orm";
import type * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type { DbQueryFailed, DbRowInvalid } from "../errors.ts";
import * as Postgres from "../postgres.ts";
import { rowsDecoder, statements, timeParam } from "../rows.ts";
import { repos, repoTopics, stars, topics, trending } from "../schema.ts";
import { homeJoin, homeObject, listedRepos, TopicCount, type TopicRepo } from "./topics.ts";

export type TrendingPeriod = (typeof trending.$inferSelect)["period"];

// How far back each period counts stars, and how many synced developers must star a repo in it before it ranks, so a
// repo two friends starred never leads. Each period lists `listed` repos and the `topics` with a page the most of them
// belong to, a topic once at least `topicAtLeast` do.
export const trendingRule = {
  periods: {
    week: { days: 7, floor: 3 },
    month: { days: 30, floor: 5 },
  } satisfies Record<TrendingPeriod, { readonly days: number; readonly floor: number }>,
  listed: 48,
  topics: 10,
  topicAtLeast: 2,
} as const;

export interface TrendingPage {
  readonly period: TrendingPeriod;
  readonly since: DateTime.Utc;
  readonly until: DateTime.Utc;
  // devs is how many synced developers starred the repo in the period.
  readonly repos: ReadonlyArray<TopicRepo>;
  readonly topics: ReadonlyArray<TopicCount>;
}

export interface Queries {
  // Counts every period's current stars back from now and writes what ranks. Returns how many repos rank in all.
  readonly refresh: (now: DateTime.Utc) => Effect.Effect<number, DbQueryFailed | DbRowInvalid>;
  // The period as the last refresh left it, or none before the first.
  readonly page: (period: TrendingPeriod) => Effect.Effect<Option.Option<TrendingPage>, DbQueryFailed | DbRowInvalid>;
}

const periods = Object.entries(trendingRule.periods);
const longest = Math.max(...periods.map(([, { days }]) => days));

// One scan of the stars the longest period holds, about 30k of 5.9M rows on prod in 2026-12, counts each repo's synced
// developers in every period. Ties go to the repo fewer developers had starred before, since more of its are new. Topics
// come from the repos' own tags with a page under the same name, read by repo from repo_topics: topic_repos has no
// index by repo, and probing it took 8 s on prod. The statement took 0.6 s to 1.9 s there.
const refresh = (now: DateTime.Utc) => {
  const at = timeParam(now);
  return sql`
    with spans as (
      select * from unnest(
        ${sql.param(periods.map(([period]) => period))}::trending_period[],
        ${sql.param(periods.map(([, { days }]) => days))}::int[],
        ${sql.param(periods.map(([, { floor }]) => floor))}::int[]
      ) as p (period, days, floor)
    ),
    counted as (
      select p.period, s.repo_id, count(*)::int as devs
      from ${stars} s join spans p on s.starred_at >= ${at} - make_interval(days => p.days)
      where s.unstarred_at is null and s.starred_at >= ${at} - make_interval(days => ${longest}::int)
        and s.starred_at <= ${at}
      group by p.period, s.repo_id
    ),
    placed as (
      select c.period, c.repo_id, c.devs,
        row_number() over (partition by c.period order by c.devs desc, r.synced_stargazers, c.repo_id) as place
      from counted c join spans p on p.period = c.period and c.devs >= p.floor
      join ${repos} r on r.id = c.repo_id and r.gone_at is null and not r.archived
    ),
    listed as (select * from placed where place <= ${trendingRule.listed}),
    tallied as (
      select l.period, m.topic,
        row_number() over (partition by l.period order by count(*) desc, max(t.devs) desc, m.topic) as place
      from listed l join ${repoTopics} m on m.repo_id = l.repo_id join ${topics} t on t.topic = m.topic
      group by l.period, m.topic having count(*) >= ${trendingRule.topicAtLeast}
    ),
    written as (
      insert into ${trending} (period, since, until, repos, topics)
      select p.period, ${at} - make_interval(days => p.days), ${at},
        coalesce((
          select jsonb_agg(jsonb_build_array(l.repo_id, l.devs) order by l.place) from listed l where l.period = p.period
        ), '[]'),
        coalesce((
          select jsonb_agg(t.topic order by t.place) from tallied t
          where t.period = p.period and t.place <= ${trendingRule.topics}
        ), '[]')
      from spans p
      on conflict (period) do update set
        since = excluded.since, until = excluded.until, repos = excluded.repos, topics = excluded.topics
    )
    select count(*)::int as count from listed`;
};

const decodeCount = rowsDecoder(Schema.Struct({ count: Schema.Int }));

const decodePeriods = rowsDecoder(
  Schema.Struct({
    since: Schema.DateTimeUtcFromMillis,
    until: Schema.DateTimeUtcFromMillis,
    repos: Schema.Array(Schema.Tuple([Schema.Finite, Schema.Int])),
    topics: Schema.Array(TopicCount),
  }),
);

export const make = Effect.gen(function* () {
  const { run, withLongTimeout } = yield* Postgres.Postgres;
  const { query } = statements(run);
  const listed = listedRepos(run, "trending.page");

  return {
    refresh: Effect.fn("Db.trending.refresh")(function* (now) {
      const [row] = yield* withLongTimeout(query("trending.refresh", decodeCount, refresh(now)));
      return row?.count ?? 0;
    }),

    page: Effect.fn("Db.trending.page")(function* (period) {
      const [row] = yield* query(
        "trending.page",
        decodePeriods,
        sql`
          select (extract(epoch from p.since) * 1000)::float8 as since,
            (extract(epoch from p.until) * 1000)::float8 as until, p.repos,
            coalesce((
              select jsonb_agg(
                jsonb_build_object('topic', o.topic, 'repos', o.repos, 'ranked', o.ranked, 'devs', o.devs,
                  'home', ${homeObject})
                order by e.place)
              from jsonb_array_elements_text(p.topics) with ordinality as e (topic, place)
              join ${topics} o on o.topic = e.topic
              ${homeJoin(sql`o`)}
            ), '[]'::jsonb) as topics
          from ${trending} p where p.period = ${period}`,
      );
      if (row === undefined) return Option.none();
      const found = yield* listed(row.repos.map(([id]) => id));
      return Option.some({
        period,
        since: row.since,
        until: row.until,
        repos: row.repos.flatMap(([id, devs]) => {
          const repo = found.get(id);
          return repo === undefined ? [] : [{ ...repo, devs }];
        }),
        topics: row.topics,
      });
    }),
  } satisfies Queries;
});
