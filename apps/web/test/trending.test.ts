import { expect, test } from "bun:test";
import { RepoId } from "@stargrep/github/schemas";
import type { Trending } from "../src/lib/rpc.ts";
import { trendingHead } from "../src/lib/trending.ts";

const repo = (id: number): Trending["repos"][number] => ({
  id: RepoId.make(id + 1),
  owner: "a-rather-long-organization-name",
  name: `a-rather-long-repository-name-${id}`,
  url: "",
  description: null,
  summary: null,
  language: null,
  topics: [],
  license: null,
  kind: null,
  archived: false,
  pushedAt: null,
  icon: null,
  ownerType: null,
  ownerAvatarUrl: null,
  devs: 50 - id,
  stars: null,
});

test("keeps the trending page's title and description short enough for search results to show whole", () => {
  for (const period of ["week", "month"] as const)
    for (const repos of [[], [repo(0)], Array.from({ length: 48 }, (_, index) => repo(index))]) {
      const { title, description } = trendingHead({ period, repos }, "stargrep");
      expect(title.length).toBeLessThanOrEqual(60);
      expect(title).toStartWith(`trending GitHub repos this ${period}`);
      expect(description.length).toBeLessThanOrEqual(160);
      expect(description.includes("a-rather-long-repository-name-0")).toBe(repos.length > 0);
    }
});
