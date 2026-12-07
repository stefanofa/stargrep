import { formatStars, Pip, RepoIcon, Tile } from "@stargrep/ui";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { and } from "../lib/head-text.ts";
import { fewAlternatives, type Reason, reasonsOf } from "../lib/repo-page.ts";
import { repoVisual } from "../lib/repo-visual.ts";
import type { RepoPage, RepoPageAlternative } from "../lib/rpc.ts";
import { formatCount } from "../lib/whose.ts";
import { textLinkClass } from "./external-text-link.tsx";

// Rows in the page's HTML before "show more": all of them on desktop, the first half shown on phones.
const step = 10;
const phoneStep = 5;

const readOn = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" });

type Target = RepoPage["repo"];

// Why the row is listed. A claim, the repo's own word, shows in the accent, and a stale repo leads with a muted dot.
// Phones keep the first reason.
function WhyLine({ reasons }: { reasons: ReadonlyArray<Reason> }) {
  if (reasons.length === 0) return null;
  return (
    <span className="pt-0.5 font-sans text-sm text-muted-foreground sm:text-meta sm:leading-5">
      {reasons.map(({ text, tone }, index) => (
        <span key={text} className={index > 0 ? "max-sm:hidden" : undefined}>
          {index > 0 && " · "}
          {tone === "stale" && (
            <span aria-hidden className="mr-2 inline-block size-2 rounded-full bg-muted-foreground opacity-archived" />
          )}
          <span className={tone === "claim" ? "font-semibold text-accent-strong" : undefined}>{text}</span>
        </span>
      ))}
    </span>
  );
}

// One alternative, a link to its own page: its place, icon, name and owner, how many people here and on GitHub star it,
// its summary, and why it is listed. Phones leave out the place and fold the counts into the owner's line.
function AlternativeRow({
  alternative,
  place,
  target,
  at,
}: {
  alternative: RepoPageAlternative;
  place: number;
  target: Target;
  at: string;
}) {
  const { owner, name, language, devs, stars } = alternative;
  const otherLanguage = language !== null && language !== target.language ? ` · ${language}` : "";
  const counts = [`${formatCount(devs)} people`, ...(stars === null ? [] : [`★ ${formatStars(stars)}`])];
  const about = alternative.summary ?? alternative.description;
  return (
    <Link
      to="/$owner/$repo"
      params={{ owner, repo: name }}
      className="group flex items-start gap-3 rounded-xs py-4 focus-visible:-outline-offset-2 sm:gap-3.5 sm:py-gap"
    >
      {/* The list is ordered, so a screen reader already says the place. */}
      <span
        aria-hidden
        className="w-[22px] shrink-0 font-display text-[16px] leading-9 font-semibold text-muted-foreground tabular-nums max-sm:hidden"
      >
        {place}
      </span>
      <RepoIcon visual={repoVisual(alternative, "row")} size="row" />
      <span className="flex min-w-0 flex-1 flex-col gap-[3px] sm:gap-1">
        <span className="flex items-baseline justify-between gap-4">
          <span className="flex min-w-0 flex-col gap-[3px] sm:flex-row sm:items-baseline sm:gap-2">
            <span className="font-display text-[19px] leading-[22px] font-semibold tracking-snug break-words transition-colors duration-120 group-hover:text-accent-strong sm:text-[20px] sm:leading-6">
              {name}
            </span>
            <span className="font-sans text-sm text-muted-foreground tabular-nums sm:text-meta">
              {`${owner}${otherLanguage}`}
              <span className="sm:hidden">{` · ${counts.toReversed().join(" · ")}`}</span>
            </span>
          </span>
          <span className="shrink-0 font-sans text-sm whitespace-nowrap text-muted-foreground tabular-nums max-sm:hidden">
            {counts.join(" · ")}
          </span>
        </span>
        {about !== null && (
          <span className="line-clamp-3 pt-[3px] font-sans text-base leading-[21px] text-secondary-foreground sm:line-clamp-2 sm:pt-0 sm:leading-[22px]">
            {about}
          </span>
        )}
        <WhyLine reasons={reasonsOf(alternative, target, at)} />
      </span>
    </Link>
  );
}

// The ranking lists a repo's alternatives once this many synced developers star it, as targetDevs in packages/db's
// alternative rule says.
const rankedFrom = 50;

// Fewer alternatives than a page needs to be worth an index: say so plainly, naming the few there are, and point to the
// repo's topic page, which ranks the repos people use with it.
function FewBox({ page, topic }: { page: RepoPage; topic: string | null }) {
  const { repo, devs, alternatives, refreshedAt } = page;
  const names = alternatives.map(({ name }) => name);
  const heading =
    refreshedAt === null ? (
      "no alternatives ranked yet"
    ) : names.length === 0 ? (
      `no repo does what ${repo.name} does`
    ) : (
      <>
        few<span className="max-sm:hidden"> repos</span>
        {` do what ${repo.name} does`}
      </>
    );
  const body =
    refreshedAt === null
      ? devs < rankedFrom
        ? `stargrep ranks a repo's alternatives once ${rankedFrom} developers here star it.`
        : "stargrep ranks this repo's alternatives in its nightly run."
      : names.length === 0
        ? `None of the repos developers here star does what ${repo.name} does.`
        : `Among the repos developers here star, only ${and(names)} ${names.length === 1 ? "comes" : "come"} close to what ${repo.name} does.`;
  return (
    <div className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3.5 gap-y-3 squircle rounded-md bg-background py-[22px] pr-6 pl-gap sm:items-start sm:gap-x-gap sm:gap-y-1.5">
      <Pip pose="unsure" size={56} className="max-sm:size-11 sm:row-span-2" />
      <h3 className="font-display text-[20px] leading-6 font-semibold tracking-snug sm:text-[22px] sm:leading-7">
        {heading}
      </h3>
      <p className="col-span-2 font-sans text-base text-pretty text-secondary-foreground sm:col-span-1 sm:col-start-2">
        {body}
        {topic !== null && (
          <>
            {" The "}
            <Link to="/topics/$topic" params={{ topic }} className={textLinkClass}>
              {`${topic} topic page`}
            </Link>
            {" ranks the repos people use with it."}
          </>
        )}
      </p>
    </div>
  );
}

// The page's lead: the repos that do what this one does, closest first, each linking to its own page. Ten rows ship in
// the HTML and phones show five of them until "show 5 more". The footer names how the list is ranked and when.
export function AlternativesTile({ page, topic, at }: { page: RepoPage; topic: string | null; at: string }) {
  const { repo, alternatives, index, refreshedAt } = page;
  const [shown, setShown] = useState(step);
  const [phoneOpen, setPhoneOpen] = useState(false);
  const few = alternatives.length < fewAlternatives;
  const rows = alternatives.slice(0, shown);
  const total = Math.max(index.alternatives, alternatives.length);
  const count = few
    ? `${alternatives.length === 0 ? "none" : alternatives.length} found`
    : `${rows.length} of ${total}`;
  const more = Math.min(step, alternatives.length - shown);
  // A few alternatives show whole on phones too, since the box under them has no "show more".
  const phoneShut = !few && !phoneOpen;
  const phoneMore = phoneShut && rows.length > phoneStep;
  return (
    <Tile className="flex min-w-0 flex-col px-gap pt-[22px] pb-gap sm:px-tile sm:pt-tile sm:pb-6">
      <div className="flex items-baseline justify-between gap-4 border-b-[1.5px] border-muted pb-3.5 sm:pb-[18px]">
        <h2 className="font-display text-xl leading-7 font-semibold tracking-snug sm:text-2xl sm:leading-[34px]">
          {`${repo.name} alternatives`}
        </h2>
        <span className="shrink-0 font-sans text-sm text-muted-foreground tabular-nums sm:text-meta">{count}</span>
      </div>
      {rows.length > 0 && (
        <ol className="flex flex-col">
          {rows.map((alternative, place) => (
            <li
              key={alternative.id}
              className={`not-last:border-b-[1.5px] not-last:border-muted ${phoneShut && place >= phoneStep ? "max-sm:hidden" : ""}`}
            >
              <AlternativeRow alternative={alternative} place={place + 1} target={repo} at={at} />
            </li>
          ))}
        </ol>
      )}
      {few ? (
        <FewBox page={page} topic={topic} />
      ) : (
        <div className="flex items-center justify-between gap-6 pt-2 sm:pt-gap">
          {phoneMore && (
            <button
              type="button"
              onClick={() => setPhoneOpen(true)}
              className="h-11 flex-1 rounded-full bg-accent-soft font-sans text-meta font-semibold transition-colors duration-120 hover:bg-accent/30 sm:hidden"
            >
              {`show ${Math.min(phoneStep, rows.length - phoneStep)} more`}
            </button>
          )}
          {more > 0 && (
            <button
              type="button"
              onClick={() => {
                setShown((current) => current + step);
                setPhoneOpen(true);
              }}
              className={`${textLinkClass} shrink-0 font-sans text-base font-medium ${phoneMore ? "max-sm:hidden" : ""}`}
            >
              {`show ${more} more`}
            </button>
          )}
          {refreshedAt !== null && (
            <p className="ml-auto text-right font-sans text-sm text-muted-foreground max-sm:hidden">
              {`ranked by how alike they are and how many developers here star them · read ${readOn.format(Date.parse(refreshedAt))}`}
            </p>
          )}
        </div>
      )}
    </Tile>
  );
}
