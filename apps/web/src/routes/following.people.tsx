import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";
import { Failure } from "../components/problem-page.tsx";

const loadFollowing = () => import("../components/following-page.tsx");

// The people a signed-in viewer follows, to prune, with the GitHub import on ?pick. Signed out, it leads to /following.
export const Route = createFileRoute("/following/people")({
  codeSplitGroupings: [],
  validateSearch: (search: Record<string, unknown>): { pick?: true } => (search.pick === true ? { pick: true } : {}),
  loader: async ({ parentMatchPromise }) =>
    (await loadFollowing()).followedPeoplePage((await parentMatchPromise).loaderData),
  head: ({ loaderData }) => loaderData?.head ?? {},
  // The page carries one viewer's follows in its HTML, so no cache may store it.
  headers: () => ({ "cache-control": "private, no-store" }),
  component: lazyRouteComponent(loadFollowing, "FollowingPeoplePage"),
  errorComponent: Failure,
});
