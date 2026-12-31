import { Button, buttonVariants, EmptyTile, SearchTile } from "@stargrep/ui";
import { Link, useLoaderData, useNavigate, useSearch } from "@tanstack/react-router";
import { useState } from "react";
import { api, type Topic, type TopicRepo, wireCode } from "../lib/rpc.ts";
import { rankedOf } from "../lib/topic-intro.ts";
import { topicSearchLimit } from "../lib/topic-search.ts";
import { type TopicSearch, useTopicSearch } from "../lib/use-topic-search.ts";
import { ListedPanel, useOpenListed } from "./listed-panel.tsx";
import { Page } from "./page.tsx";
import { PicksTile } from "./picks-tile.tsx";
import { type OpenListed, RepoList } from "./repo-list.tsx";
import { TopicLinksTile } from "./topic-links-tile.tsx";
import { TopicTile } from "./topic-tile.tsx";

export { sharedPage } from "../lib/shared-page.ts";
export { topicHead } from "../lib/topic-intro.ts";

// What the route finds for a typed topic: its page, the topic another spelling leads to, or nothing.
export type FoundTopic =
  | { readonly kind: "found"; readonly topic: Topic }
  | { readonly kind: "elsewhere"; readonly topic: string }
  | { readonly kind: "missing" };

export const loadTopic = (typed: string): Promise<FoundTopic> =>
  api()
    .topic({ topic: typed })
    .then(
      (topic): FoundTopic =>
        topic.topic === typed ? { kind: "found", topic } : { kind: "elsewhere", topic: topic.topic },
      (error: unknown): FoundTopic => {
        if (wireCode(error) === "TOPIC_NOT_FOUND" || wireCode(error) === "BAD_REQUEST") return { kind: "missing" };
        throw error;
      },
    );

// The stars page's words for a search that didn't answer, and for a network that asked too often.
const missed = {
  failed: {
    pose: "scared",
    heading: "stargrep couldn't search that",
    body: "the search didn't answer. try again in a moment.",
  },
  limited: { pose: "unsure", heading: "lots of searches from your network", body: "give it a minute, then try again." },
} as const;

const step = 12;

// The repos under the search: the topic's own, most starred by people here, or what the search found.
function Repos({
  topic,
  ranked,
  search,
  retry,
  onOpen,
}: {
  topic: string;
  ranked: ReadonlyArray<TopicRepo>;
  search: TopicSearch;
  retry: () => void;
  onOpen: OpenListed;
}) {
  const [shown, setShown] = useState(step);
  switch (search.kind) {
    case "idle":
      return (
        <RepoList
          heading="most starred by people here"
          repos={ranked.slice(0, shown)}
          ranked
          more={ranked.length > shown ? () => setShown((count) => count + step * 3) : undefined}
          onOpen={onOpen}
        />
      );
    case "searching":
      return (
        <RepoList
          heading="searching…"
          repos={search.earlier.length === 0 ? undefined : search.earlier}
          busy
          onOpen={onOpen}
        />
      );
    case "found":
      return (
        <RepoList
          heading={`found ${search.results.length}${search.results.length === topicSearchLimit ? "+" : ""}`}
          repos={search.results}
          onOpen={onOpen}
        />
      );
    case "none":
      return (
        <EmptyTile
          pose="sad"
          heading="nothing matches that"
          body={`no ${topic} repo matches "${search.q}". try other words.`}
        />
      );
    case "failed":
      return (
        <EmptyTile {...missed[search.limited ? "limited" : "failed"]}>
          <Button variant="primary" size="lg" className="mt-2" onClick={retry}>
            try again
          </Button>
        </EmptyTile>
      );
  }
}

// A GitHub topic's page: the topic and the people into it, a search over all of its repos as you type, the repos people
// here star most, and topics nearby. A row opens the repo panel through ?repo=.
function TopicView({ topic }: { topic: Topic }) {
  const params = useSearch({ from: "/topics/$topic" });
  const { viewer } = useLoaderData({ from: "__root__" });
  const navigate = useNavigate();
  const [query, setQuery] = useState(params.q ?? "");
  const { search, retry } = useTopicSearch(topic.topic, query);
  // Typing replaces ?q= as it goes, so a search is a link to share without filling the history.
  const type = (next: string) => {
    setQuery(next);
    void navigate({
      to: ".",
      search: (previous) => ({ ...previous, q: next.trim() === "" ? undefined : next }),
      replace: true,
    });
  };

  const ranked = rankedOf(topic);
  const found = search.kind === "found" ? search.results : search.kind === "searching" ? search.earlier : [];
  const { opener, onOpen, close } = useOpenListed();

  return (
    <Page here="discover" dock>
      <TopicTile topic={topic} query={query.trim() === "" ? undefined : query.trim()} />
      <SearchTile
        query={query}
        onQueryChange={type}
        label={`Search ${topic.topic} repos`}
        placeholder={`search ${topic.topic} repos in plain words`}
      />
      <div className="grid items-start gap-gap lg:grid-cols-[minmax(0,780fr)_minmax(0,400fr)]">
        <Repos topic={topic.topic} ranked={ranked} search={search} retry={retry} onOpen={onOpen} />
        <div className="flex min-w-0 flex-col gap-gap empty:hidden">
          {topic.related.length > 0 && (
            <TopicLinksTile heading="related" label="related topics" topics={topic.related} />
          )}
          <PicksTile signedIn={viewer !== null} />
        </div>
      </div>
      <ListedPanel listed={[...ranked, ...found]} repo={params.repo} opener={opener} onClose={close} />
    </Page>
  );
}

// Another topic is another page, with its own search.
export function TopicPage() {
  const { topic } = useLoaderData({ from: "/topics/$topic" });
  return <TopicView key={topic.topic} topic={topic} />;
}

// A topic without a page: say so, and lead to the topics that have one.
export function TopicMissing() {
  return (
    <Page here="discover">
      <EmptyTile
        pose="unsure"
        heading="no page for this topic yet"
        body="a topic gets a page once enough developers star its repos."
      >
        <Link to="/topics" className={buttonVariants({ variant: "primary", size: "lg", className: "mt-2" })}>
          see all topics
        </Link>
      </EmptyTile>
    </Page>
  );
}
