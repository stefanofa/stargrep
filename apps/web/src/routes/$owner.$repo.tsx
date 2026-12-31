import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";
import { Failure } from "../components/problem-page.tsx";

const loadRepo = () => import("../components/repo-page.tsx");

// A repo's page at /owner/repo, led by its alternatives. Its own chunk reads the repo, sends a renamed or recased address
// to the current one, and builds the head, so the landing carries only this route.
export const Route = createFileRoute("/$owner/$repo")({
  codeSplitGroupings: [],
  loader: async ({ params, parentMatchPromise }) =>
    (await loadRepo()).repoPage(params, (await parentMatchPromise).loaderData),
  head: ({ loaderData }) => loaderData?.head ?? {},
  headers: ({ loaderData }) => loaderData?.headers,
  pendingComponent: lazyRouteComponent(loadRepo, "RepoLoading"),
  component: lazyRouteComponent(loadRepo, "RepoPage"),
  notFoundComponent: lazyRouteComponent(loadRepo, "RepoMissing"),
  errorComponent: Failure,
});
