import { describe, expect, test } from "bun:test";
import type { RepoId } from "@stargrep/github/schemas";
import {
  alternativeRule,
  type Candidate,
  judge,
  type Named,
  nameKeys,
  nothingNamed,
  type PoolRepo,
  rank,
} from "../src/queries/alternative-rule.ts";
import { poolRanges } from "../src/queries/alternatives.ts";

const express: PoolRepo = {
  id: 1 as RepoId,
  owner: "expressjs",
  name: "express",
  kinds: ["framework"],
  statuses: [],
  topics: ["nodejs", "http", "server"],
  devs: 776,
  uses: [500],
  claims: [],
};

const candidate = (id: number, overrides: Partial<Candidate> = {}): Candidate => ({
  id: id as RepoId,
  owner: `owner-${id}`,
  name: `repo-${id}`,
  kinds: ["framework"],
  statuses: [],
  topics: [],
  devs: 100,
  uses: [],
  claims: [],
  distance: 0.2,
  ...overrides,
});

// The subject express spells is 900 as a member and 901 as a comparison. The one nodejs spells is 500.
const spelled = (name: string): Named =>
  name === "express"
    ? { members: new Set([900]), comparisons: new Set([901]) }
    : name === "nodejs"
      ? { members: new Set([500]), comparisons: new Set() }
      : nothingNamed;

describe("judge", () => {
  test("keeps rivals of the same kind family and drops the rest by the first rule that fails", () => {
    const cases: ReadonlyArray<readonly [string, Candidate, ReturnType<typeof judge>]> = [
      ["a framework", candidate(2), null],
      ["a library, the same family", candidate(3, { kinds: ["library"] }), null],
      ["an app", candidate(4, { kinds: ["app"] }), "kind"],
      ["no kind", candidate(5, { kinds: [] }), "kind"],
      ["the same owner in another case", candidate(6, { owner: "ExpressJS" }), "owner"],
      ["named after it", candidate(7, { name: "express-session" }), "name"],
      ["built for it", candidate(8, { uses: [900] }), "built-for"],
      ["what it is built on", candidate(9, { name: "nodejs" }), "built-on"],
    ];
    expect(cases.map(([what, each]) => [what, judge(express, each, spelled)])).toEqual(
      cases.map(([what, , drop]) => [what, drop]),
    );
  });

  test("applies only the rules that read the repos when no names are resolved", () => {
    expect([
      judge(express, candidate(8, { uses: [900] })),
      judge(express, candidate(6, { owner: "expressjs" })),
    ]).toEqual([null, "owner"]);
  });

  test("keeps a short name from matching inside others", () => {
    const ky = { ...express, name: "ky" };
    expect(judge(ky, candidate(2, { name: "kysely" }))).toBe(null);
  });
});

describe("rank", () => {
  test("orders by distance less developer support and a claim, and penalizes a deprecated one", () => {
    const near = candidate(10, { distance: 0.15, devs: 9 });
    const backed = candidate(11, { distance: 0.17, devs: 999 });
    const claiming = candidate(12, { distance: 0.19, devs: 99, claims: [901] });
    const stale = candidate(13, { distance: 0.12, devs: 99, statuses: ["deprecated"] });
    const ranked = rank(express, [stale, near, claiming, backed, candidate(14, { kinds: ["app"] })], spelled);
    expect([ranked.passing, ranked.kept.map(({ candidate, place, claims }) => [candidate.id, place, claims])]).toEqual([
      4,
      [
        [11, 1, false],
        [12, 2, true],
        [13, 3, false],
        [10, 4, false],
      ],
    ]);
  });

  test("keeps the first of the list's length and gives each its shared kind and topics", () => {
    const many = Array.from({ length: alternativeRule.keep + 5 }, (_, index) =>
      candidate(100 + index, {
        kinds: ["library", "framework"],
        topics: ["server", "http"],
        distance: 0.1 + index / 1000,
      }),
    );
    const ranked = rank(express, many, spelled);
    expect([ranked.passing, ranked.kept.length, ranked.kept[0]?.sharedKind, ranked.kept[0]?.sharedTopics]).toEqual([
      alternativeRule.keep + 5,
      alternativeRule.keep,
      "framework",
      ["http", "server"],
    ]);
  });
});

test("nameKeys spells a name as the label keys subjects use", () => {
  expect([nameKeys("next.js"), nameKeys("react-router"), nameKeys("uv")]).toEqual([
    ["next.js", "next"],
    ["reactrouter"],
    ["uv"],
  ]);
});

test("poolRanges covers every ID once, in ranges that widen", () => {
  const covers = (max: number) => {
    const ranges = poolRanges(max, 32);
    return [
      ranges[0]?.[0],
      ranges.at(-1)?.[1],
      ranges.every(([from, to], index) => from < to && (index === 0 || ranges[index - 1]?.[1] === from)),
    ];
  };
  expect([covers(1_486_599_179), covers(8), covers(0)]).toEqual([
    [0, 1_486_599_180, true],
    [0, 9, true],
    [0, 1, true],
  ]);
  const widths = poolRanges(1_486_599_179, 32).map(([from, to]) => to - from);
  expect([widths.length, (widths[1] ?? 0) < (widths[30] ?? 0)]).toEqual([32, true]);
});
