import * as Cloudflare from "@alchemy.run/cloudflare";
import type * as Embeddings from "@stargrep/ai/embeddings";
import { FetchIcon, type IconQueue } from "@stargrep/core/icons";
import type { EnrichQueue, Prefill } from "@stargrep/core/repos";
import type { SyncQueue } from "@stargrep/core/stars";
import type * as Db from "@stargrep/db";
import type * as GitHub from "@stargrep/github/github";
import type { BudgetShare } from "@stargrep/github/schemas";
import type { RuntimeContext } from "alchemy/RuntimeContext";
import * as Effect from "effect/Effect";
import type * as Layer from "effect/Layer";
import type { Observe } from "./analytics.ts";
import * as Alternatives from "./jobs/alternatives.ts";
import * as KnowledgeCount from "./jobs/knowledge-count.ts";
import * as People from "./jobs/people.ts";
import * as Prune from "./jobs/prune.ts";
import * as StarCheck from "./jobs/star-check.ts";
import * as SummaryBatches from "./jobs/summary-batches.ts";
import * as Sweeps from "./jobs/sweeps.ts";
import * as Topics from "./jobs/topics.ts";
import * as Trending from "./jobs/trending.ts";

// The enrichment sweep, the metadata sweep, the projection sweep, and the star check. The first retry delay is 10
// minutes, so a repo goes out again within 10 minutes of its backoff ending, a repo due a metadata embedding gets it
// within 10 minutes of the line having room, and a stale repo_facets row is projected within 10 minutes. The star check
// probes the accounts due in StarCheck.settings, which counts on this period. All four run from this one handler on
// the same minutes. A preview's Neon compute suspends after 5 idle minutes, and a query at any other minute would leave
// it no idle window, so it would never scale to zero.
const sweepSchedule = "*/10 * * * *";
// The backfill walks every repo whose icon was never checked or is due its 30-day refresh, a page per message. A chain
// can outlast a day, so each run resumes the one chain where it stands rather than starting a second.
const iconBackfillSchedule = "20 4 * * *";
// The prune, and the batch of summaries no person waits for. On a sweep minute, so it adds no database wake-up of its
// own.
const pruneSchedule = "40 * * * *";
// Listing reads the nightly count. It runs on a sweep minute, so it wakes the database no extra time.
const knowledgeCountSchedule = "30 3 * * *";
// The people list changes by the day, so it refreshes nightly, on a sweep minute after the count. Topic pages read the
// people list's copy of stars, so they refresh right after it, in the same run, and the trending page, which names
// topics with a page, after them.
const peopleSchedule = "50 3 * * *";
// Repo pages' alternatives are ranked about an eighth at a time each night, about 8 minutes in all, on a sweep minute
// after the topics refresh has had time to finish.
const alternativesSchedule = "0 5 * * *";

export const scheduleAll = <E>(
  runtime: Layer.Layer<
    | Db.Db
    | EnrichQueue.EnrichQueue
    | IconQueue.IconQueue
    | Embeddings.Embeddings
    | GitHub.GitHub
    | SyncQueue.SyncQueue
    | Layer.Services<typeof Prefill.layer>,
    E,
    RuntimeContext
  >,
  share: BudgetShare,
  observe: Observe,
) =>
  Effect.all([
    Cloudflare.Workers.cron(sweepSchedule, () =>
      Effect.all(
        [Sweeps.run(runtime).pipe(observe("Sweeps")), StarCheck.run(runtime, share).pipe(observe("Star check"))],
        {
          concurrency: "unbounded",
          discard: true,
        },
      ),
    ),
    Cloudflare.Workers.cron(iconBackfillSchedule, () =>
      FetchIcon.startBackfill().pipe(Effect.provide(runtime), observe("Icon backfill")),
    ),
    Cloudflare.Workers.cron(pruneSchedule, () =>
      Effect.all(
        [Prune.run(runtime).pipe(observe("Prune")), SummaryBatches.run(runtime).pipe(observe("Summary batches"))],
        { concurrency: "unbounded", discard: true },
      ),
    ),
    Cloudflare.Workers.cron(knowledgeCountSchedule, () => KnowledgeCount.run(runtime).pipe(observe("Knowledge count"))),
    Cloudflare.Workers.cron(peopleSchedule, () =>
      People.run(runtime).pipe(
        observe("People"),
        Effect.andThen(Topics.run(runtime).pipe(observe("Topics"))),
        Effect.andThen(Trending.run(runtime).pipe(observe("Trending"))),
      ),
    ),
    Cloudflare.Workers.cron(alternativesSchedule, () => Alternatives.run(runtime).pipe(observe("Alternatives"))),
  ]);
