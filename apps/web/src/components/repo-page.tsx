import { buttonVariants, EmptyTile, Skeleton, Tile } from "@stargrep/ui";
import { Link, notFound, redirect, useLoaderData, useParams } from "@tanstack/react-router";
import type { Session } from "../lib/page-data.ts";
import { canonicalLinks, previewMeta, siteTitle } from "../lib/preview.ts";
import { isRepoAddress, repoHead, repoImage, repoPath } from "../lib/repo-page.ts";
import { api, type RepoPage as RepoPageData, wireCode } from "../lib/rpc.ts";
import { sharedPage } from "../lib/shared-page.ts";
import { topicPattern } from "../lib/topic-path.ts";
import { AlternativesTile } from "./alternatives-tile.tsx";
import { ComparedTile } from "./compared-tile.tsx";
import { textLinkClass } from "./external-text-link.tsx";
import { Page } from "./page.tsx";
import { RepoTile } from "./repo-tile.tsx";
import { TopicChipList } from "./topic-chips.tsx";

// The repo the address names, or null when stargrep has none there.
const readRepo = (owner: string, name: string) =>
  api()
    .repoPage({ owner, name })
    .catch((error: unknown) => {
      if (wireCode(error) === "REPO_NOT_FOUND" || wireCode(error) === "BAD_REQUEST") return null;
      throw error;
    });

// The topic page a repo's name leads to, such as packer's, which carries the repos people use with it.
const ownTopic = (name: string) => {
  const topic = name.toLowerCase();
  return topicPattern.test(topic)
    ? api()
        .topicPages({ topics: [topic] })
        .then(
          ({ pages }) => pages[0]?.page ?? null,
          () => null,
        )
    : Promise.resolve(null);
};

// The route's loader. An address in another case, or under a name the repo held before, moves to the repo's own for
// good. A page search engines should not index, such as a gone repo's or one with few alternatives, still renders and
// says noindex, so its links count. `at` is when the server read the page, which dates its pushes the same way in the
// browser.
export const repoPage = async (
  { owner, repo: name }: { owner: string; repo: string },
  session: Session | undefined,
) => {
  if (session === undefined) throw new Error("no session");
  if (!isRepoAddress(owner, name)) throw notFound();
  const [page, topic] = await Promise.all([readRepo(owner, name), ownTopic(name)]);
  if (page === null) throw notFound();
  const { repo, index } = page;
  if (repo.owner !== owner || repo.name !== name)
    throw redirect({ to: "/$owner/$repo", params: { owner: repo.owner, repo: repo.name }, statusCode: 301 });
  const path = repoPath(repo);
  const words = repoHead(page, siteTitle);
  return {
    page,
    topic,
    // @effect-diagnostics-next-line globalDate:off - repo pages load no Effect, so the loader reads the platform's clock.
    at: new Date().toISOString(),
    headers: sharedPage,
    head: {
      meta: [
        ...previewMeta(session.site, { ...words, path, image: repoImage(repo) }),
        ...(index.indexable ? [] : [{ name: "robots", content: "noindex, follow" }]),
      ],
      links: index.indexable ? canonicalLinks(session.site, path) : [],
    },
  };
};

// The repo's GitHub topics, a chip for each with a page, then the topic page its name leads to. A repo without topics
// still points there.
function TopicsTile({ page, topic }: { page: RepoPageData; topic: string | null }) {
  const { topics, repo } = page;
  if (topics.length === 0 && topic === null) return null;
  return (
    <Tile className="flex min-w-0 flex-col gap-3.5 px-gap pt-[22px] pb-gap sm:gap-4 sm:px-6 sm:pt-[26px] sm:pb-6">
      <h2 className="font-display text-[22px] leading-7 font-semibold tracking-snug">
        {topics.length > 0 ? "topics" : `more on ${repo.name}`}
      </h2>
      {topics.length > 0 ? (
        <TopicChipList topics={topics} chip="h-[30px] px-3" className="gap-2" />
      ) : (
        <p className="font-sans text-base text-secondary-foreground">
          {`Repos about ${topic}, ranked by how many people here star them.`}
        </p>
      )}
      {topic !== null && (
        <Link
          to="/topics/$topic"
          params={{ topic }}
          className={`${textLinkClass} self-start font-sans text-meta font-medium`}
        >
          {`${topic} topic page →`}
        </Link>
      )}
    </Tile>
  );
}

const twoColumns = "grid items-start gap-gap lg:grid-cols-[minmax(0,780fr)_minmax(0,400fr)]";

// A repo's page, led by its alternatives: the repo, then the repos that do the same job, the ones that compare with it
// on the butter tile, and its topics. Discover is lit, as on topic pages.
export function RepoPage() {
  const { page, topic, at } = useLoaderData({ from: "/$owner/$repo" });
  return (
    <Page here="discover">
      <RepoTile page={page} at={at} />
      <div className={twoColumns}>
        <AlternativesTile key={page.repo.id} page={page} topic={topic} at={at} />
        <div className="flex min-w-0 flex-col gap-gap empty:hidden">
          {page.comparedWith.length > 0 && <ComparedTile page={page} />}
          <TopicsTile page={page} topic={topic} />
        </div>
      </div>
    </Page>
  );
}

// The page's frame while the next repo loads, at its final size.
export function RepoLoading() {
  return (
    <Page here="discover">
      <Tile aria-busy className="flex flex-col gap-4 px-gap pt-[22px] pb-gap sm:px-[30px] sm:pt-[30px] sm:pb-6">
        <div className="flex items-center gap-3 sm:gap-5">
          <Skeleton className="size-11 shrink-0 squircle rounded-sm sm:size-16" />
          <span className="flex flex-1 flex-col gap-2">
            <Skeleton className="h-7 w-40 sm:h-10 sm:w-56" />
            <Skeleton className="h-4 w-64 max-w-full" />
          </span>
        </div>
        <Skeleton className="h-4 w-full max-w-[720px] sm:ml-[84px]" />
        <Skeleton className="h-4 w-4/5 max-w-[600px] sm:ml-[84px]" />
      </Tile>
      <div className={twoColumns}>
        <Tile className="flex min-w-0 flex-col gap-5 px-gap pt-[22px] pb-gap sm:px-tile sm:pt-tile sm:pb-6">
          <Skeleton className="h-7 w-56" />
          {Array.from({ length: 4 }, (_, index) => (
            <span key={index} className="flex items-start gap-3.5">
              <Skeleton className="size-9 shrink-0 squircle rounded-sm" />
              <span className="flex flex-1 flex-col gap-2">
                <Skeleton className="h-5 w-36" />
                <Skeleton className="h-4 w-4/5" />
              </span>
            </span>
          ))}
        </Tile>
      </div>
    </Page>
  );
}

// No repo at this address: say so, and offer it on GitHub, where it may live without anyone here starring it.
export function RepoMissing() {
  const { owner, repo } = useParams({ strict: false });
  const github = owner !== undefined && repo !== undefined && isRepoAddress(owner, repo);
  return (
    <Page here="discover">
      <EmptyTile
        pose="unsure"
        heading="no page for this repo"
        body="stargrep makes a page for a repo once a developer here stars it."
      >
        <div className="mt-2 flex flex-wrap justify-center gap-2.5">
          {github && (
            <a
              href={`https://github.com/${owner}/${repo}`}
              target="_blank"
              rel="noopener"
              className={buttonVariants({ variant: "primary", size: "lg" })}
            >
              look on GitHub ↗
            </a>
          )}
          <Link to="/topics" className={buttonVariants({ variant: github ? "secondary" : "primary", size: "lg" })}>
            see all topics
          </Link>
        </div>
      </EmptyTile>
    </Page>
  );
}
