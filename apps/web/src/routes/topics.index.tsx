import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";
import { Failure } from "../components/problem-page.tsx";

const loadTopics = () => import("../components/discover-pages.ts");

// Discover's topics segment, every topic with a page. It shares discover's chunk with people, which also builds its
// head, so the landing and the stars engine carry none of it.
export const Route = createFileRoute("/topics/")({
  codeSplitGroupings: [],
  loader: async ({ parentMatchPromise }) => (await loadTopics()).topicsPage((await parentMatchPromise).loaderData),
  head: ({ loaderData }) => loaderData?.head ?? {},
  headers: ({ loaderData }) => loaderData?.headers,
  component: lazyRouteComponent(loadTopics, "TopicsPage"),
  errorComponent: Failure,
});
