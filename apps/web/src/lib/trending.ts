import { and, descriptionLimit, fits, type PageHead, titleLimit } from "./head-text.ts";
import type { Trending, TrendingPeriod } from "./rpc.ts";

// What each period is called on the page.
export const periodWords: Readonly<Record<TrendingPeriod, string>> = { week: "this week", month: "this month" };

// The trending page's title and description for search results: what it ranks, over which span, and the repos that
// lead it.
export const trendingHead = ({ period, repos }: Pick<Trending, "period" | "repos">, site: string): PageHead => {
  const span = periodWords[period];
  const title = fits(titleLimit, [
    `trending GitHub repos ${span}, by developers' stars · ${site}`,
    `trending GitHub repos ${span}, by developers' stars`,
  ]);
  const leaders = repos.map(({ owner, name }) => `${owner}/${name}`);
  const lead = `The GitHub repos developers on ${site} starred most ${span}`;
  const description = fits(descriptionLimit, [
    ...[3, 2, 1]
      .filter((count) => leaders.length >= count)
      .map((count) => `${lead}, led by ${and(leaders.slice(0, count))}.`),
    `${lead}.`,
  ]);
  return { title, description };
};

const shortDay = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" });

// The days a period counted, such as Nov 30 to Dec 7, in UTC as stargrep stores stars.
export const spanOf = (since: string, until: string) =>
  `${shortDay.format(Date.parse(since))} to ${shortDay.format(Date.parse(until))}`;
