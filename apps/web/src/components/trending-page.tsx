import { Button, EmptyTile } from "@stargrep/ui";
import { Link, useLoaderData, useRouter, useSearch } from "@tanstack/react-router";
import { useState } from "react";
import type { Session } from "../lib/page-data.ts";
import { canonicalLinks, previewMeta, siteTitle } from "../lib/preview.ts";
import { api, type Trending, type TrendingPeriod } from "../lib/rpc.ts";
import { sharedPage } from "../lib/shared-page.ts";
import { periodWords, spanOf, trendingHead } from "../lib/trending.ts";
import { DiscoverHead, discoverBody } from "./discover-pages.ts";
import { ListedPanel, useOpenListed } from "./listed-panel.tsx";
import { Page } from "./page.tsx";
import { RepoList } from "./repo-list.tsx";
import { TopicLinksTile } from "./topic-links-tile.tsx";

// What /trending knows when it paints: the period's repos, or that the API refused them.
export type FirstTrending = { readonly kind: "found"; readonly trending: Trending } | { readonly kind: "failed" };

const path = "/trending";

// The route's loader: the period's repos and the page's head, whose words for search results name the repos that lead.
export const trendingPage = async (period: TrendingPeriod, session: Session | undefined) => {
  if (session === undefined) throw new Error("no session");
  const first = await api()
    .trending({ period })
    .then(
      (trending): FirstTrending => ({ kind: "found", trending }),
      (): FirstTrending => ({ kind: "failed" }),
    );
  const words = trendingHead(first.kind === "found" ? first.trending : { period, repos: [] }, siteTitle);
  return {
    period,
    first,
    headers: first.kind === "found" ? sharedPage : undefined,
    head: { meta: previewMeta(session.site, { ...words, path }), links: canonicalLinks(session.site, path) },
  };
};

const periods: ReadonlyArray<TrendingPeriod> = ["week", "month"];
// The week's address has no search, which the router would count as part of every period's address.
const exactly = { exact: true } as const;

// The period, beside discover's segments on desktop and under them on phones, in the field's place.
function PeriodSwitch({ period }: { period: TrendingPeriod }) {
  return (
    <nav aria-label="Period" className="sm:w-95 sm:shrink-0">
      <ul className="flex h-[46px] items-center gap-0.5 rounded-full bg-card p-1 sm:h-12">
        {periods.map((each) => (
          <li key={each} className="flex h-full flex-1">
            <Link
              to="/trending"
              search={each === "week" ? {} : { period: each }}
              activeOptions={exactly}
              aria-current={each === period ? "page" : undefined}
              className="flex flex-1 items-center justify-center rounded-full font-sans text-meta font-medium text-secondary-foreground transition-[color,background-color] duration-120 hover:text-foreground aria-[current=page]:bg-accent-soft aria-[current=page]:font-semibold aria-[current=page]:text-foreground sm:text-[15px]"
            >
              {periodWords[each]}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

// The period didn't load. Trying again runs this page's loader alone, since the root's runs only on the server.
function Unloaded() {
  const router = useRouter();
  const [retrying, setRetrying] = useState(false);
  return (
    <EmptyTile pose="scared" heading="couldn't load trending" body="stargrep couldn't read what's trending just now.">
      <Button
        variant="primary"
        size="lg"
        className="mt-2"
        disabled={retrying}
        onClick={() => {
          setRetrying(true);
          router.invalidate({ filter: (match) => match.routeId === "/trending" }).finally(() => setRetrying(false));
        }}
      >
        try again
      </Button>
    </EmptyTile>
  );
}

const step = 12;

// The repos people here starred most in the period, a dozen at first, and the topics most of them carry beside them. A
// row opens the repo panel through ?repo=.
function Ranked({ trending }: { trending: Trending }) {
  const { repo } = useSearch({ from: "/trending" });
  const { opener, onOpen, close } = useOpenListed();
  const [shown, setShown] = useState(step);
  const span = periodWords[trending.period];
  const { repos, topics, since, until } = trending;
  return (
    <div className="grid items-start gap-gap lg:grid-cols-[minmax(0,780fr)_minmax(0,400fr)]">
      <RepoList
        heading={
          <>
            {`trending ${span}`}
            {since !== null && until !== null && (
              <span className="pl-2.5 font-sans text-sm font-normal tracking-normal text-muted-foreground tabular-nums sm:text-[15px]">
                {spanOf(since, until)}
              </span>
            )}
          </>
        }
        repos={repos.slice(0, shown)}
        ranked
        more={repos.length > shown ? () => setShown((count) => count + step * 3) : undefined}
        onOpen={onOpen}
      />
      {topics.length > 0 && <TopicLinksTile heading={`topics ${span}`} label="trending topics" topics={topics} />}
      <ListedPanel listed={repos} repo={repo} opener={opener} onClose={close} />
    </div>
  );
}

// Discover's trending segment: what the developers stargrep follows starred most this week or this month.
export function TrendingPage() {
  const { first, period } = useLoaderData({ from: "/trending" });
  return (
    <Page here="discover">
      <div className={discoverBody}>
        <DiscoverHead segment="trending">
          <PeriodSwitch period={period} />
        </DiscoverHead>
        {first.kind === "failed" ? (
          <Unloaded />
        ) : first.trending.repos.length === 0 ? (
          <EmptyTile pose="unsure" heading="nothing trending yet" body="trending fills in overnight." />
        ) : (
          <Ranked key={period} trending={first.trending} />
        )}
      </div>
    </Page>
  );
}
