import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";
import { Failure } from "../components/problem-page.tsx";
import { repoSearch } from "../lib/repo-search.ts";

const loadTrending = () => import("../components/trending-page.tsx");

// Discover's trending segment, this week or, with ?period=month, this month. Both name /trending as canonical. Its own
// chunk builds the page and its head, so the landing and the stars engine carry none of it.
export const Route = createFileRoute("/trending")({
  codeSplitGroupings: [],
  validateSearch: (search: Record<string, unknown>): { period?: "month"; repo?: string } => ({
    ...(search.period === "month" ? { period: "month" } : {}),
    ...repoSearch(search),
  }),
  loaderDeps: ({ search: { period } }) => ({ period }),
  loader: async ({ deps: { period }, parentMatchPromise }) =>
    (await loadTrending()).trendingPage(period ?? "week", (await parentMatchPromise).loaderData),
  head: ({ loaderData }) => loaderData?.head ?? {},
  headers: ({ loaderData }) => loaderData?.headers,
  component: lazyRouteComponent(loadTrending, "TrendingPage"),
  errorComponent: Failure,
});
