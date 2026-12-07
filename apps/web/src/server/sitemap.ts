import { bestOf } from "../lib/best-of.ts";
import type { Client } from "../lib/rpc.ts";
import { indexable } from "./robots.ts";

// A topic gets a place in the sitemap once this many of its repos rank, and only the topics the most synced developers
// are into, so search engines see the topics worth landing on, plus every one of those whose page answers a common
// search. Raise the count as Search Console shows them indexed.
export const sitemapRanked = 100;
export const sitemapTopics = 300;

// The repo pages in the sitemap, the ones the most synced developers star, a pilot to widen as Search Console shows them
// indexed.
export const sitemapRepos = 500;

const pages = ["/", "/people", "/topics", "/trending", "/developers"];

interface Entry {
  readonly path: string;
  // When the page last changed, where stargrep knows it.
  readonly modified?: string | undefined;
}

const xmlText = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const topicEntries = async (client: Client) => {
  const topics: Array<{ readonly topic: string; readonly devs: number }> = [];
  for (let offset: number | null = 0; offset !== null; ) {
    const page = await client.listTopics({ limit: 200, offset });
    const kept = page.topics.filter((topic) => topic.ranked >= sitemapRanked);
    topics.push(...kept);
    offset = kept.length < page.topics.length ? null : page.nextOffset;
  }
  return topics
    .sort((a, b) => b.devs - a.devs)
    .filter(({ topic }, place) => place < sitemapTopics || bestOf.has(topic))
    .map(({ topic }): Entry => ({ path: `/topics/${encodeURIComponent(topic)}` }));
};

// The people list's pages, each changed last by its newest star. Other logins' pages stay out.
const personEntries = async (client: Client) => {
  const people: Array<Entry> = [];
  for (let offset: number | null = 0; offset !== null; ) {
    const page = await client.people({ sort: "recently-active", limit: 100, offset });
    people.push(...page.people.map((person) => ({ path: `/@${person.login}`, modified: person.lastStarredAt })));
    offset = page.nextOffset;
  }
  return people;
};

// The repo pages search engines should index, the most starred by synced developers first, each changed last when its
// alternatives were ranked.
const repoEntries = async (client: Client) => {
  const repos: Array<Entry> = [];
  for (let offset: number | null = 0; offset !== null && repos.length < sitemapRepos; ) {
    const page = await client.repoPages({ limit: Math.min(200, sitemapRepos - repos.length), offset });
    repos.push(
      ...page.pages.map(({ owner, name, modified }) => ({
        path: `/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`,
        modified,
      })),
    );
    offset = page.nextOffset;
  }
  return repos;
};

const urlset = (origin: string, entries: ReadonlyArray<Entry>) => {
  const url = ({ path, modified }: Entry) =>
    `  <url><loc>${xmlText(`${origin}${path}`)}</loc>${modified === undefined ? "" : `<lastmod>${modified}</lastmod>`}</url>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries.map(url).join("\n")}
</urlset>
`;
};

// The site's pages, the topic pages most developers are into, most first, then the people list's pages.
export const pagesSitemap = async (client: Client, origin: string) => {
  const [topics, people] = await Promise.all([topicEntries(client), personEntries(client)]);
  return urlset(origin, [...pages.map((path) => ({ path })), ...topics, ...people]);
};

// The repo pages, a sitemap of their own so the pilot widens without touching the rest.
export const reposSitemap = async (client: Client, origin: string) => urlset(origin, await repoEntries(client));

// The sitemaps the index lists, by path. Each reads the API, which changes once a night.
export const sitemaps: Readonly<Record<string, (client: Client, origin: string) => Promise<string>>> = {
  "/sitemap-pages.xml": pagesSitemap,
  "/sitemap-repos.xml": reposSitemap,
};

// /sitemap.xml, which robots.txt names: an index of the sitemaps above.
export const sitemapIndex = (origin: string) => `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${Object.keys(sitemaps)
  .map((path) => `  <sitemap><loc>${xmlText(`${origin}${path}`)}</loc></sitemap>`)
  .join("\n")}
</sitemapindex>
`;

// The params that open a repo panel, filter a list, or change how it reads. Every page names its own path as canonical
// without them, so crawling each one costs a fetch and finds nothing new. A search, ?q=, stays crawlable, since a shared
// search is how most links reach a person's page, and so does the landing's ?user=.
const uncrawled = ["repo", "lang", "archived", "starred", "topic", "sort", "view", "months", "period", "error"];

// Search engines may read only prod's own host, and find its sitemap here.
export const robots = (url: string) =>
  indexable(url)
    ? [
        "User-agent: *",
        "Allow: /",
        ...uncrawled.flatMap((param) => [`Disallow: /*?${param}=`, `Disallow: /*&${param}=`]),
        `Sitemap: ${new URL("/sitemap.xml", url).href}`,
        "",
      ].join("\n")
    : "User-agent: *\nDisallow: /\n";
