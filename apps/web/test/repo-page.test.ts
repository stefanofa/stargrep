import { expect, test } from "bun:test";
import { RepoId } from "@stargrep/github/schemas";
import { descriptionLimit, titleLimit } from "../src/lib/head-text.ts";
import { isRepoAddress, reasonsOf, repoHead } from "../src/lib/repo-page.ts";
import type { RepoPage, RepoPageAlternative } from "../src/lib/rpc.ts";

const at = "2026-12-07T03:00:00.000Z";

const alternative = (
  name: string,
  {
    language = "JavaScript",
    pushedAt = "2026-11-01T00:00:00.000Z",
    ...reasons
  }: Partial<RepoPageAlternative["reasons"]> & {
    language?: string | null;
    pushedAt?: string | null;
  } = {},
): RepoPageAlternative => ({
  id: RepoId.make(name.length),
  owner: `${name}js`,
  name,
  url: "",
  description: null,
  summary: null,
  language,
  topics: [],
  license: null,
  kind: "framework",
  archived: false,
  pushedAt,
  icon: null,
  ownerType: null,
  ownerAvatarUrl: null,
  devs: 100,
  stars: null,
  mutual: false,
  reasons: { kind: "framework", topics: [], sharedDevs: 0, closeness: "close", claims: false, ...reasons },
});

const express = {
  owner: "expressjs",
  name: "express",
  language: "JavaScript",
  summary:
    "A minimal web framework for Node.js that routes HTTP requests through middleware. It powers countless APIs and sites, and its plugin ecosystem is huge.",
  description: null,
};

const headOf = (names: ReadonlyArray<string>, repo: Partial<typeof express> = {}) =>
  repoHead(
    { repo: { ...express, ...repo }, alternatives: names.map((name) => alternative(name)) } as unknown as Pick<
      RepoPage,
      "repo" | "alternatives"
    >,
    "stargrep",
  );

test("a repo page's title leads with as many alternatives as fit, and its description stays whole in results", () => {
  const twenty = ["koa", "fastify", "hapi", ...Array.from({ length: 17 }, (_, index) => `framework-${index}`)];
  expect(headOf(twenty).title).toBe("express alternatives: koa, fastify and 18 more · stargrep");
  expect(headOf(twenty, { name: "a-longer-repo-name" }).title).toBe(
    "a-longer-repo-name alternatives: koa and 19 more · stargrep",
  );
  expect(headOf(twenty.slice(0, 5)).title).toBe("express: what it is and who stars it · stargrep");
  for (const names of [[], ["koa"], twenty.slice(0, 5), twenty])
    for (const repo of [{}, { name: "a-name-longer-than-most-titles-can-hold" }]) {
      const { title, description } = headOf(names, repo);
      expect(title.length).toBeLessThanOrEqual(titleLimit);
      expect(description.length).toBeLessThanOrEqual(descriptionLimit);
      expect(description).toStartWith("A minimal web framework for Node.js");
    }
  expect(headOf(twenty).description).toBe(
    "A minimal web framework for Node.js that routes HTTP requests through middleware. 20 alternatives developers star, from koa to framework-16.",
  );
});

test("an alternative says it is one only when it claims so, and says first when nobody pushed it for a year", () => {
  const text = (reasons: ReturnType<typeof reasonsOf>) => reasons.map(({ text, tone }) => `${tone}: ${text}`);
  expect(text(reasonsOf(alternative("koa", { sharedDevs: 312, topics: ["web", "http"] }), express, at))).toEqual([
    "fact: also a JavaScript framework",
    "fact: also tagged web and http",
    "fact: 312 people star both",
  ]);
  expect(text(reasonsOf(alternative("fastify", { claims: true, sharedDevs: 1 }), express, at))).toEqual([
    "claim: says it's an alternative to express",
    "fact: also a JavaScript framework",
    "fact: 1 person stars both",
  ]);
  expect(
    text(reasonsOf(alternative("gin", { language: "Go", pushedAt: "2024-09-02T00:00:00.000Z" }), express, at)),
  ).toEqual(["stale: last pushed Sep 2024", "fact: also a framework", "fact: in Go, not JavaScript"]);
});

test("a repo page's address is a GitHub login no page of the site holds, then a repo name", () => {
  for (const [owner, name, page] of [
    ["expressjs", "express", true],
    ["langchain-ai", "langchain", true],
    ["vercel", "next.js", true],
    ["topics", "react", false],
    ["Trending", "week", false],
    ["og", "card", false],
    ["expressjs", "..", false],
    ["expressjs", "a b", false],
    ["-bad-", "express", false],
  ] as const)
    expect([owner, name, isRepoAddress(owner, name)]).toEqual([owner, name, page]);
});
