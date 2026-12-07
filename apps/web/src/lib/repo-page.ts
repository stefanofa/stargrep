import { isGitHubLogin } from "@stargrep/github/login";
import { and, descriptionLimit, fits, type PageHead, titleLimit } from "./head-text.ts";
import { cardPath, type PreviewImage } from "./preview.ts";
import type { RepoPage, RepoPageAlternative } from "./rpc.ts";
import { formatCount } from "./whose.ts";

// The first path segments the site's own pages, the API and the Worker answer, which no repo page may take.
const reserved = new Set([
  "api",
  "assets",
  "auth",
  "developers",
  "following",
  "health",
  "icons",
  "mcp",
  "og",
  "people",
  "privacy",
  "rpc",
  "search",
  "terms",
  "topics",
  "trending",
]);

const repoName = /^[A-Za-z0-9._-]{1,100}$/;

// Whether /owner/name could be a repo's page: a GitHub login that no page of the site holds, and a repo name.
export const isRepoAddress = (owner: string, name: string) =>
  isGitHubLogin(owner) && !reserved.has(owner.toLowerCase()) && repoName.test(name) && name !== "." && name !== "..";

export const repoPath = ({ owner, name }: { readonly owner: string; readonly name: string }) => `/${owner}/${name}`;

// A repo page's card, which names the repo and its closest alternatives.
export const repoImage = (repo: { readonly owner: string; readonly name: string }): PreviewImage => ({
  path: `${cardPath}repos/${repo.owner}/${repo.name}.png`,
  alt: `${repo.name} alternatives developers star, on stargrep`,
});

// A page lists alternatives worth an index once this many pass, as the API's verdict counts them.
export const fewAlternatives = 8;

// A repo's kind as one of something, after "also".
const oneKind: Readonly<Record<string, string>> = {
  app: "an app",
  library: "a library",
  framework: "a framework",
  cli: "a CLI",
  plugin: "a plugin",
  model: "a model",
  database: "a database",
  "system-software": "system software",
};

const monthYear = new Intl.DateTimeFormat("en", { month: "short", year: "numeric", timeZone: "UTC" });
const monthDay = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" });
const yearOf = new Intl.DateTimeFormat("en", { year: "numeric", timeZone: "UTC" });

const year = 365 * 86_400_000;

// When a repo was last pushed, as of `at`: the day within the same year, the month before it.
export const pushedOn = (pushedAt: string, at: string) => {
  const pushed = Date.parse(pushedAt);
  return yearOf.format(pushed) === yearOf.format(Date.parse(at)) ? monthDay.format(pushed) : monthYear.format(pushed);
};

// One reason a repo is listed as another's alternative: a claim, the repo's own word, which the row marks; a fact the
// ranking stored; or that nobody pushed to it for a year.
export interface Reason {
  readonly text: string;
  readonly tone: "claim" | "fact" | "stale";
}

const fact = (text: string): Reason => ({ text, tone: "fact" });

// Why an alternative is listed, strongest first, from the facts the ranking stored: that it says it is one, the kind
// and language both share or the language it is written in instead, the topics both carry, and how many people here
// star both. `at` is when the list was ranked, so a repo nobody pushed for a year says so.
export const reasonsOf = (
  alternative: RepoPageAlternative,
  target: { readonly name: string; readonly language: string | null },
  at: string,
): ReadonlyArray<Reason> => {
  const { claims, kind, topics, sharedDevs } = alternative.reasons;
  const sameLanguage = alternative.language !== null && alternative.language === target.language;
  const kindWords = kind === null ? undefined : oneKind[kind];
  const described = [
    ...(claims ? [{ text: `says it's an alternative to ${target.name}`, tone: "claim" } as const] : []),
    ...(kindWords === undefined
      ? []
      : [fact(sameLanguage ? `also ${kindWords.replace(/^(an?) /, `$1 ${target.language} `)}` : `also ${kindWords}`)]),
    ...(!sameLanguage && alternative.language !== null && target.language !== null
      ? [fact(`in ${alternative.language}, not ${target.language}`)]
      : []),
    ...(topics.length > 0 ? [fact(`also tagged ${and(topics.slice(0, 2))}`)] : []),
  ].slice(0, 2);
  const stale =
    alternative.pushedAt !== null && Date.parse(at) - Date.parse(alternative.pushedAt) > year
      ? [{ text: `last pushed ${monthYear.format(Date.parse(alternative.pushedAt))}`, tone: "stale" } as const]
      : [];
  return [
    ...stale,
    ...described,
    ...(sharedDevs > 0
      ? [fact(`${formatCount(sharedDevs)} ${sharedDevs === 1 ? "person stars" : "people star"} both`)]
      : []),
  ].slice(0, 3);
};

// The summary's first sentence, for a description that has room for one.
const firstSentence = (text: string) => text.match(/^.+?[.!?](?=\s|$)/)?.[0] ?? text;

// Cuts text at a word to at most `limit` characters, with an ellipsis when it cut.
const cut = (text: string, limit: number) => {
  if (text.length <= limit) return text;
  const words = text.slice(0, limit).replace(/\s+\S*$/, "");
  return `${words.replace(/[,;:.]$/, "")}…`;
};

// A repo page's title and description for search results. A page with enough alternatives leads with them, as people
// search for "<repo> alternatives", naming the closest that fit. A page with few says what the repo is instead.
export const repoHead = (page: Pick<RepoPage, "repo" | "alternatives">, site: string): PageHead => {
  const { repo, alternatives } = page;
  const names = alternatives.map(({ name }) => name);
  const count = names.length;
  const listed = (shown: number) =>
    shown === count ? and(names.slice(0, shown)) : `${names.slice(0, shown).join(", ")} and ${count - shown} more`;
  const title =
    count >= fewAlternatives
      ? fits(titleLimit, [
          ...[3, 2, 1].map((shown) => `${repo.name} alternatives: ${listed(shown)} · ${site}`),
          `${repo.name} alternatives · ${site}`,
          `${repo.name} alternatives`,
        ])
      : fits(titleLimit, [
          `${repo.name}: what it is and who stars it · ${site}`,
          `${repo.owner}/${repo.name} · ${site}`,
          repo.name,
        ]);
  const about = repo.summary ?? repo.description ?? `${repo.owner}/${repo.name} on GitHub.`;
  const sentence = firstSentence(about);
  const range = count > 1 ? `, from ${names[0]} to ${names.at(-1)}` : count === 1 ? `: ${names[0]}` : "";
  const offer =
    count === 0
      ? "See who stars it on stargrep."
      : `${count} ${count === 1 ? "alternative" : "alternatives"} developers star${range}`;
  const description =
    count === 0
      ? fits(descriptionLimit, [
          `${sentence} ${offer}`,
          `${cut(sentence, descriptionLimit - offer.length - 1)} ${offer}`,
        ])
      : fits(descriptionLimit, [
          `${sentence} ${offer}, with why each fits and who stars both.`,
          `${sentence} ${offer}.`,
          `${cut(sentence, descriptionLimit - offer.length - 2)} ${offer}.`,
        ]);
  return { title, description };
};
