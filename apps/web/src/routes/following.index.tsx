import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";
import { Failure } from "../components/problem-page.tsx";

const loadFollowing = () => import("../components/following-page.tsx");

// What the people a signed-in viewer follows starred lately. Its own chunk, as topic pages are, builds the page and its
// head, so the landing and the stars engine carry none of it. A GitHub user named following lives at /@following.
export const Route = createFileRoute("/following/")({
  codeSplitGroupings: [],
  loader: async ({ parentMatchPromise }) =>
    (await loadFollowing()).followingPage((await parentMatchPromise).loaderData),
  head: ({ loaderData }) => loaderData?.head ?? {},
  // The page carries one viewer's follows in its HTML, so no cache may store it.
  headers: () => ({ "cache-control": "private, no-store" }),
  pendingComponent: lazyRouteComponent(loadFollowing, "FollowingLoading"),
  component: lazyRouteComponent(loadFollowing, "FollowingPage"),
  errorComponent: Failure,
});
