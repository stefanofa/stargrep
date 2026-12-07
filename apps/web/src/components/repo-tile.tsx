import { formatStars, RepoIcon, Tile } from "@stargrep/ui";
import type { ReactNode } from "react";
import { pushedOn, repoPath } from "../lib/repo-page.ts";
import { repoVisual } from "../lib/repo-visual.ts";
import type { RepoPage } from "../lib/rpc.ts";
import { formatCount, peopleCount } from "../lib/whose.ts";
import { ExternalTextLink } from "./external-text-link.tsx";
import { PersonPill } from "./person-pill.tsx";
import { ShareButton } from "./share-button.tsx";

const maxUses = 5;
const maxFaces = 5;

// The summary's first two sentences, which phones show, and the rest.
const splitSummary = (summary: string) => {
  const two = summary.match(/^(?:.+?[.!?](?:\s+|$)){1,2}/)?.[0] ?? summary;
  return [two.trimEnd(), summary.slice(two.length)] as const;
};

// GitHub's facts about the repo in one line, and how many people here star it. Phones shorten the people count and
// leave out the last push.
function Facts({ page, at }: { page: RepoPage; at: string }) {
  const { repo, stars, devs, state } = page;
  const people = (
    <>
      <span className="max-sm:hidden">starred by </span>
      {peopleCount(devs)}
      <span className="max-sm:hidden"> on stargrep</span>
    </>
  );
  const facts: ReadonlyArray<readonly [key: string, fact: ReactNode]> = [
    ...(stars === null ? [] : [["stars", `★ ${formatStars(stars)}`] as const]),
    ...(devs > 0 ? [["people", people] as const] : []),
    ...(repo.language === null ? [] : [["language", repo.language] as const]),
    // GitHub says NOASSERTION for a license it could not name, which tells a reader nothing.
    ...(repo.license === null || repo.license === "NOASSERTION" ? [] : [["license", repo.license] as const]),
    ...(state === "live" ? [] : [["state", state === "gone" ? "gone from GitHub" : "archived"] as const]),
  ];
  return (
    <p className="col-span-3 font-sans text-sm text-muted-foreground tabular-nums sm:col-span-1 sm:col-start-2 sm:text-base">
      {facts.map(([key, fact], index) => (
        <span key={key}>
          {index > 0 && " · "}
          {fact}
        </span>
      ))}
      {repo.pushedAt !== null && state !== "gone" && (
        <span className="max-sm:hidden">{` · pushed ${pushedOn(repo.pushedAt, at)}`}</span>
      )}
    </p>
  );
}

// What the repo is, in its summary, and what people use it for, in the subjects it holds. Phones read the summary's first
// two sentences and scroll the chips sideways.
function About({ page }: { page: RepoPage }) {
  const { repo, uses } = page;
  const summary = repo.summary ?? repo.description;
  const [lead, rest] = summary === null ? ["", ""] : splitSummary(summary);
  if (summary === null && uses.length === 0) return null;
  return (
    <div className="flex min-w-0 flex-col gap-3.5 sm:pl-[84px]">
      {summary !== null && (
        <p className="max-w-[720px] font-sans text-base text-pretty text-secondary-foreground sm:text-lg">
          {lead}
          {rest !== "" && <span className="max-sm:hidden">{` ${rest}`}</span>}
        </p>
      )}
      {uses.length > 0 && (
        <div className="flex items-center gap-1.5 max-sm:-mx-5 max-sm:overflow-x-auto max-sm:px-5 max-sm:[mask-image:linear-gradient(to_left,transparent,#000_20px)] max-sm:[scrollbar-width:none] sm:flex-wrap sm:gap-2">
          <h2 className="pr-1 font-sans text-meta font-normal whitespace-nowrap text-muted-foreground max-sm:sr-only">
            people use it for
          </h2>
          <ul className="contents">
            {uses.slice(0, maxUses).map(({ atom, label }) => (
              <li
                key={atom}
                className="shrink-0 rounded-full bg-accent-soft px-[11px] py-1.5 font-sans text-sm font-medium whitespace-nowrap sm:px-3 sm:py-[5px] sm:text-meta"
              >
                {label}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

// Developers who star the repo, people on the people list first, each opening their stars, then how many more do.
function StarredBy({ page }: { page: RepoPage }) {
  const { people, total } = page.stargazers;
  const shown = people.slice(0, maxFaces);
  const more = total - shown.length;
  return (
    <section
      aria-label="starred by"
      className="flex flex-col gap-2.5 border-t-[1.5px] border-muted pt-3.5 sm:flex-row sm:flex-wrap sm:items-center sm:pt-gap"
    >
      <h2 className="font-sans text-sm font-normal text-muted-foreground sm:pr-1.5 sm:text-base">starred by</h2>
      <ul className="flex items-center gap-1.5 max-sm:-mx-5 max-sm:overflow-x-auto max-sm:px-5 max-sm:[mask-image:linear-gradient(to_left,transparent,#000_20px)] max-sm:[scrollbar-width:none] sm:contents">
        {shown.map(({ login }) => (
          <li key={login} className="shrink-0">
            <PersonPill
              login={login}
              className="gap-1.5 py-[3px] pr-3 pl-[3px] max-sm:[&>img]:size-[26px] sm:gap-2 sm:py-1 sm:pr-3.5 sm:pl-1 sm:text-[15px]"
            />
          </li>
        ))}
        {more > 0 && (
          <li className="shrink-0 pl-1.5 font-sans text-meta font-medium whitespace-nowrap text-muted-foreground tabular-nums sm:text-base">
            {`+${formatCount(more)} more`}
          </li>
        )}
      </ul>
    </section>
  );
}

// The repo a page is about: its icon, its name as the page's heading, its address on GitHub, what GitHub says of it, and
// share. `at` is when the page was read, which dates its last push. Then its summary, what people use it for, and who stars it.
export function RepoTile({ page, at }: { page: RepoPage; at: string }) {
  const { repo, state } = page;
  const path = repoPath(repo);
  return (
    <Tile className="flex flex-col gap-3.5 px-gap pt-[22px] pb-gap sm:gap-gap sm:px-[30px] sm:pt-[30px] sm:pb-6">
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-3.5 sm:gap-x-5 sm:gap-y-1.5">
        <div className="sm:row-span-2">
          <RepoIcon visual={repoVisual(repo, "hero")} size="hero" />
        </div>
        <div className="flex min-w-0 flex-col gap-0.5 sm:flex-row sm:flex-wrap sm:items-baseline sm:gap-x-3.5 sm:self-end">
          <h1 className="min-w-0 font-display text-[28px] leading-[30px] font-semibold tracking-tight break-words sm:text-4xl sm:leading-[44px]">
            {repo.name}
          </h1>
          {state === "gone" ? (
            <span className="font-sans text-sm text-muted-foreground sm:text-base">{`${repo.owner}/${repo.name}`}</span>
          ) : (
            <span className="font-sans text-sm font-medium sm:text-base">
              <ExternalTextLink href={repo.url}>
                {`${repo.owner}/${repo.name}`}
                <span className="max-sm:hidden"> on GitHub</span>
                {" ↗"}
              </ExternalTextLink>
            </span>
          )}
        </div>
        <div className="sm:row-span-2 sm:ml-1 sm:self-start">
          <ShareButton
            page={{ path, title: `${repo.name} alternatives on stargrep`, event: "repo_shared" }}
            query={undefined}
            className="max-sm:size-[42px]"
          />
        </div>
        <Facts page={page} at={at} />
      </div>
      <About page={page} />
      {page.stargazers.people.length > 0 && <StarredBy page={page} />}
    </Tile>
  );
}
