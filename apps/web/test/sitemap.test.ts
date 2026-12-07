import { expect, test } from "bun:test";
import type { Client } from "../src/lib/rpc.ts";
import { pagesSitemap, reposSitemap, robots, sitemapIndex, sitemapRepos, sitemaps } from "../src/server/sitemap.ts";

// 303 topics rank enough repos: the 300 that the most developers are into make the sitemap, and so does
// terminal-emulator, whose page answers a common search. effect, with too few ranked repos, never does.
const listed = [
  { topic: "react", repos: 6900, ranked: 6815, devs: 4475 },
  { topic: "nextjs", repos: 8145, ranked: 1057, devs: 2900 },
  { topic: "c++", repos: 300, ranked: 120, devs: 3100 },
  ...Array.from({ length: 299 }, (_, index) => ({ topic: `t${index}`, repos: 200, ranked: 150, devs: 1000 - index })),
  { topic: "terminal-emulator", repos: 272, ranked: 121, devs: 503 },
  { topic: "effect", repos: 169, ranked: 50, devs: 9000 },
];

const people = [
  { login: "karpathy", lastStarredAt: "2026-12-01T10:00:00.000Z" },
  { login: "api", lastStarredAt: "2026-11-30T08:00:00.000Z" },
  { login: "gaearon", lastStarredAt: "2026-11-02T12:00:00.000Z" },
];

// More indexable repo pages than the sitemap's pilot lists, owner casing as on GitHub.
const indexable = Array.from({ length: sitemapRepos + 40 }, (_, index) => ({
  owner: index === 0 ? "expressjs" : `Owner${index}`,
  name: index === 0 ? "express" : `repo.${index}`,
  devs: 9000 - index,
  modified: "2026-12-07T03:00:00.000Z",
}));

const client = {
  people: async ({ offset = 0, limit = 24 }: { offset?: number; limit?: number }) => {
    const page = people.slice(offset, offset + Math.min(limit, 2));
    const next = offset + page.length;
    return { people: page, nextOffset: next < people.length ? next : null };
  },
  listTopics: async ({ offset = 0, limit = 60 }: { offset?: number; limit?: number }) => {
    const topics = listed.slice(offset, offset + Math.min(limit, 100));
    const next = offset + topics.length;
    return { topics, total: listed.length, nextOffset: next < listed.length ? next : null };
  },
  repoPages: async ({ offset = 0, limit = 200 }: { offset?: number; limit?: number }) => {
    const pages = indexable.slice(offset, offset + limit);
    const next = offset + pages.length;
    return { pages, total: indexable.length, nextOffset: next < indexable.length ? next : null };
  },
} as unknown as Client;

const urlsOf = (xml: string) =>
  [...xml.matchAll(/<url><loc>([^<]+)<\/loc>(?:<lastmod>([^<]+)<\/lastmod>)?<\/url>/g)].map(([, loc, lastmod]) =>
    lastmod === undefined ? loc : [loc, lastmod],
  );

test("indexes a sitemap of the site's pages and one of the repo pages", async () => {
  expect(
    [...sitemapIndex("https://stargrep.com").matchAll(/<sitemap><loc>([^<]+)<\/loc><\/sitemap>/g)].map(
      ([, loc]) => loc,
    ),
  ).toEqual(Object.keys(sitemaps).map((path) => `https://stargrep.com${path}`));
  const repos = urlsOf(await reposSitemap(client, "https://stargrep.com"));
  expect(repos.length).toBe(sitemapRepos);
  expect(repos.slice(0, 2)).toEqual([
    ["https://stargrep.com/expressjs/express", "2026-12-07T03:00:00.000Z"],
    ["https://stargrep.com/Owner1/repo.1", "2026-12-07T03:00:00.000Z"],
  ]);
});

test("lists the site's pages, the topics the most developers are into, and the people list's pages", async () => {
  const urls = urlsOf(await pagesSitemap(client, "https://stargrep.com"));
  expect(urls.length).toBe(5 + 301 + 3);
  expect([...urls.slice(0, 8), ...urls.slice(-6)]).toEqual([
    "https://stargrep.com/",
    "https://stargrep.com/people",
    "https://stargrep.com/topics",
    "https://stargrep.com/trending",
    "https://stargrep.com/developers",
    "https://stargrep.com/topics/react",
    "https://stargrep.com/topics/c%2B%2B",
    "https://stargrep.com/topics/nextjs",
    "https://stargrep.com/topics/t295",
    "https://stargrep.com/topics/t296",
    "https://stargrep.com/topics/terminal-emulator",
    ["https://stargrep.com/@karpathy", "2026-12-01T10:00:00.000Z"],
    ["https://stargrep.com/@api", "2026-11-30T08:00:00.000Z"],
    ["https://stargrep.com/@gaearon", "2026-11-02T12:00:00.000Z"],
  ]);
});

test("points search engines at the sitemap on prod and keeps them off every other host", () => {
  const prod = robots("https://stargrep.com/robots.txt");
  expect(prod).toContain("Sitemap: https://stargrep.com/sitemap.xml");
  // Google's rule: the longest matching pattern wins, and * matches any run of characters.
  const crawled = (path: string) =>
    prod
      .split("\n")
      .map((line) => line.match(/^(Allow|Disallow): (.*)$/))
      .filter((rule) => rule !== null)
      .filter(([, , pattern]) =>
        new RegExp(`^${(pattern ?? "").replace(/[.?+()[\]]/g, "\\$&").replaceAll("*", ".*")}`).test(path),
      )
      .sort((a, b) => (b[2]?.length ?? 0) - (a[2]?.length ?? 0))[0]?.[1] !== "Disallow";
  for (const [path, allowed] of [
    ["/@karpathy", true],
    ["/@karpathy?q=rust+tui", true],
    ["/?user=karpathy", true],
    ["/topics/react?q=state", true],
    ["/@karpathy?repo=a%2Fb", false],
    ["/@karpathy?q=rust&lang=Rust", false],
    ["/@karpathy?archived=true", false],
    ["/@karpathy?starred=2026-01", false],
    ["/@karpathy/taste?months=all", false],
    ["/people?topic=rust", false],
    ["/topics/react?repo=a%2Fb", false],
    ["/trending", true],
    ["/trending?period=month", false],
  ] as const)
    expect([path, crawled(path)]).toEqual([path, allowed]);
  expect(robots("https://pr-175.preview.stargrep.com/robots.txt")).toBe("User-agent: *\nDisallow: /\n");
});
