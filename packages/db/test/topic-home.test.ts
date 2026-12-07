import { describe, expect, test } from "bun:test";
import { type HomeCandidate, ownsTopic, pickHomes } from "../src/queries/topic-home.ts";

describe("ownsTopic", () => {
  test("the project's own org owns a repo named like its topic, and a namesake's org does not", () => {
    const owned = [
      ["react", "react"],
      ["golang", "go"],
      ["rust-lang", "rust"],
      ["withastro", "astro"],
      ["vuejs", "vue"],
      ["getsentry", "sentry"],
      ["react", "react-native"],
      ["honojs", "hono"],
    ];
    const others = [
      ["jenkinsci", "docker"],
      ["TheAlgorithms", "python"],
      ["python-websockets", "websockets"],
      ["golang-jwt", "jwt"],
      ["bitwarden", "android"],
      ["TanStack", "ai"],
      ["hashicorp", "packer"],
    ];
    expect(owned.filter(([owner, topic]) => !ownsTopic(owner as string, topic as string))).toEqual([]);
    expect(others.filter(([owner, topic]) => ownsTopic(owner as string, topic as string))).toEqual([]);
  });
});

describe("pickHomes", () => {
  // The two most starred repos named like each topic on prod on 2026-12-07, with the developers of each topic's third
  // ranked repo as the floor.
  let id = 0;
  const named = (topic: string, full: string, devs: number, floor: number, linked = false): HomeCandidate => ({
    topic,
    id: ++id,
    owner: full.split("/")[0] as string,
    devs,
    stars: 0,
    linked,
    floor,
  });
  const candidates = [
    // hashicorp/packer carries no topics, and leads the two namesakes that tag packer.
    named("packer", "gusztavvargadr/packer", 5, 77),
    named("packer", "hashicorp/packer", 225, 77),
    // Namesakes that would not place in the topic's top three.
    named("docker", "jenkinsci/docker", 52, 1004),
    named("docker", "nextcloud/docker", 40, 1004),
    named("devops", "Pradumnasaraf/DevOps", 22, 401),
    named("deep-learning", "yusugomori/DeepLearning", 48, 1120),
    named("api", "disease-sh/API", 41, 687),
    // The project's own org owns honojs/hono and sqlite/sqlite, so they need only lead their namesakes.
    named("hono", "honojs/hono", 416, 146),
    named("hono", "intlify/hono", 3, 146),
    named("sqlite", "sqlite/sqlite", 98, 438),
    named("sqlite", "mackyle/sqlite", 33, 438),
    // A word several popular repos are named has no home.
    named("fonts", "powerline/fonts", 295, 249),
    named("fonts", "google/fonts", 288, 249),
    // A repo a Link decision gave the topic's subject wins whatever its namesakes.
    named("vue", "vuejs/core", 40, 900, true),
    named("vue", "vuejs/vue", 900, 900),
  ];

  test("names the repo that clearly leads the repos named like its topic, and none for a namesake", () => {
    const homes = pickHomes(candidates);
    const owner = (topic: string) => candidates.find(({ id }) => id === homes.get(topic))?.owner ?? null;
    const topics = ["packer", "docker", "devops", "deep-learning", "api", "hono", "sqlite", "fonts"];
    expect(Object.fromEntries(topics.map((topic) => [topic, owner(topic)]))).toEqual({
      packer: "hashicorp",
      docker: null,
      devops: null,
      "deep-learning": null,
      api: null,
      hono: "honojs",
      sqlite: "sqlite",
      fonts: null,
    });
    expect(homes.get("vue")).toBe(candidates.find(({ linked }) => linked)?.id);
  });
});
