import { describe, expect, test } from "bun:test";
import { RepoId } from "@stargrep/github/schemas";
import { bestOf } from "../src/lib/best-of.ts";
import type { Topic, TopicRepo } from "../src/lib/rpc.ts";
import { topicHead, topicMix } from "../src/lib/topic-intro.ts";

const repo = (id: number, kind: string | null, language: string | null): TopicRepo => ({
  id: RepoId.make(id + 1),
  owner: "a-rather-long-organization-name",
  name: `a-rather-long-repository-name-${id}`,
  url: "",
  description: null,
  summary: null,
  language,
  topics: [],
  license: null,
  kind,
  archived: false,
  pushedAt: null,
  icon: null,
  ownerType: null,
  ownerAvatarUrl: null,
  devs: 100 - id,
  stars: null,
});

const topic = (core: ReadonlyArray<TopicRepo>, about: string | null = null): Topic => ({
  topic: "infrastructure-as-code",
  repos: 12_345,
  ranked: core.length,
  devs: 40,
  icon: null,
  about,
  home: null,
  core: [...core],
  built: [],
  related: [],
  people: [],
});

describe("topicMix", () => {
  test("says mainly only of the few kinds and languages more than half the repos share", () => {
    const mostly = (count: number, kind: string, language: string) =>
      Array.from({ length: count }, (_, index) => repo(index, kind, language));
    expect(topicMix(topic([...mostly(6, "cli", "Go"), ...mostly(4, "library", "Rust")]))).toBe(
      "The infrastructure-as-code repos people here star most are mainly CLIs in Go.",
    );
    // Five of ten is no majority, so the two together are named.
    expect(topicMix(topic([...mostly(5, "cli", "Go"), ...mostly(5, "library", "Rust")]))).toBe(
      "The infrastructure-as-code repos people here star most are mainly CLIs and libraries in Go and Rust.",
    );
    const scattered = ["C", "Go", "Lua", "Nim", "Zig", "Elm", "Ruby", "Java"].map((language, index) =>
      repo(index, null, language),
    );
    expect(topicMix(topic(scattered))).toBeNull();
  });
});

describe("topicHead", () => {
  test("keeps the title and description short enough for search results to show whole", () => {
    const core = Array.from({ length: 12 }, (_, index) => repo(index, "cli", "Go"));
    const about = "Infrastructure as code is the practice of managing infrastructure through definition files.";
    for (const page of [topic(core), topic(core, about), topic(core, `${about} ${about}`)]) {
      const { title, description } = topicHead(page, "stargrep");
      expect(title.length).toBeLessThanOrEqual(60);
      expect(description.length).toBeLessThanOrEqual(160);
      expect(description).toContain("a-rather-long-organization-name/a-rather-long-repository-name-0");
    }
    expect(topicHead(topic(core.slice(0, 1), "Short words."), "stargrep").description.startsWith("Short words.")).toBe(
      true,
    );
  });

  test("leads with the search a best-of topic's page answers", () => {
    for (const name of bestOf.keys()) {
      const core = Array.from({ length: 12 }, (_, index) => repo(index, "cli", "Go"));
      const page = { ...topic(core, "What the topic is, in GitHub's words."), topic: name };
      const { title, description } = topicHead(page, "stargrep");
      const best = bestOf.get(name);
      expect(title.length).toBeLessThanOrEqual(60);
      expect(title).toStartWith(`${best?.heading}, ranked by developers' stars`);
      expect(description.length).toBeLessThanOrEqual(160);
      expect(description).toStartWith(`${best?.repos} ranked by how many developers star them, led by`);
    }
  });
});
