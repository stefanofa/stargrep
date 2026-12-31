import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";
import { Failure } from "../components/problem-page.tsx";
import type { PeopleSort } from "../lib/rpc.ts";
import { topicSearch } from "../lib/topic-path.ts";

const sorts: ReadonlyArray<PeopleSort> = ["most-like-you", "recently-active"];
const isPeopleSort = (value: unknown): value is PeopleSort => sorts.some((sort) => sort === value);
const loadPeople = () => import("../components/discover-pages.ts");

// Discover's people segment, in an order with ?sort= and into a topic with ?topic=. A GitHub user named people lives at
// /@people. It shares discover's chunk with topics, which also builds its head, so the landing and the stars engine
// carry none of it.
export const Route = createFileRoute("/people")({
  codeSplitGroupings: [],
  validateSearch: (search: Record<string, unknown>): { sort?: PeopleSort | undefined; topic?: string | undefined } => ({
    ...(isPeopleSort(search.sort) ? { sort: search.sort } : {}),
    ...topicSearch(search),
  }),
  loaderDeps: ({ search }) => search,
  loader: async ({ deps, parentMatchPromise }) =>
    (await loadPeople()).peoplePage(deps, (await parentMatchPromise).loaderData),
  head: ({ loaderData }) => loaderData?.head ?? {},
  headers: ({ loaderData }) => loaderData?.headers,
  component: lazyRouteComponent(loadPeople, "PeoplePage"),
  errorComponent: Failure,
});
