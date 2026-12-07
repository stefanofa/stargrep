import type { RepoId } from "@stargrep/github/schemas";
import { labelKey } from "@stargrep/knowledge/label-key";
import type { KindId, StatusId } from "@stargrep/knowledge/registry";

// Which repos are listed as another's alternatives, and in what order. The numbers were checked by hand on 22 named
// repos and a sample of 150 in 2026-12, see the repo pages section of docs/architecture.md.
export const alternativeRule = {
  // A repo may be listed as an alternative once this many synced developers and GitHub stars back it.
  pool: { devs: 10, stars: 1000 },
  // A repo gets its own list once this many synced developers star it.
  targetDevs: 50,
  // Cosine distance between summary embeddings past which a repo is too far to list.
  distance: 0.28,
  keep: 20,
  // The score subtracts this much per tenfold of synced developers, subtracts a bonus when the alternative says it is
  // one, and adds a penalty when its README says it is deprecated or unmaintained.
  devsWeight: 0.05,
  claimBonus: 0.03,
  stalePenalty: 0.05,
  sharedTopics: 5,
} as const;

// Kinds a repo can't be an alternative in: a list, a course, a template, a config, or a dataset is a page about tools,
// not a tool, so the pool leaves out every repo whose primary kind is one.
export const auxiliaryKinds: ReadonlyArray<KindId> = ["list", "learning", "template", "config", "dataset"];

// Kinds that count as one when matching an alternative's kind to the repo's. A framework and a library compete, and so
// do an app, a CLI, and system software. Every other kind is a family of its own.
const families: Partial<Record<KindId, string>> = {
  library: "code",
  framework: "code",
  app: "tool",
  cli: "tool",
  "system-software": "tool",
};
const familyOf = (kind: KindId) => families[kind] ?? kind;

export interface PoolRepo {
  readonly id: RepoId;
  readonly owner: string;
  readonly name: string;
  readonly kinds: ReadonlyArray<KindId>;
  readonly statuses: ReadonlyArray<StatusId>;
  readonly topics: ReadonlyArray<string>;
  readonly devs: number;
  // The subject origins the repo is for or built with, and the ones it says it is an alternative to.
  readonly uses: ReadonlyArray<number>;
  readonly claims: ReadonlyArray<number>;
}

export interface Candidate extends PoolRepo {
  readonly distance: number;
}

// The subject origins a repo's name spells: the ones a filter on those subjects matches, and the ones a comparison
// with them matches.
export interface Named {
  readonly members: ReadonlySet<number>;
  readonly comparisons: ReadonlySet<number>;
}

export const nothingNamed: Named = { members: new Set(), comparisons: new Set() };

// Why a candidate is not listed, in the order the rules are tried.
export type Drop = "kind" | "owner" | "name" | "built-for" | "built-on";

export interface Alternative {
  readonly candidate: Candidate;
  readonly place: number;
  // The first of the repo's kinds the alternative holds too, or null when they share only a family.
  readonly sharedKind: KindId | null;
  readonly sharedTopics: ReadonlyArray<string>;
  // The alternative says it is an alternative to the repo.
  readonly claims: boolean;
}

export interface Ranked {
  // How many candidates passed every rule, which may be more than the list keeps.
  readonly passing: number;
  readonly kept: ReadonlyArray<Alternative>;
}

const squashed = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

// The label keys a repo's name may be spelled as, without spaces: itself and without a trailing js. Subject keys are
// compared without spaces too, so next.js finds the subjects next.js and next, and tailwindcss finds tailwind css.
export const nameKeys = (name: string): ReadonlyArray<string> => {
  const key = labelKey(name)?.replace(/ /g, "");
  if (key === undefined) return [];
  return [...new Set([key, key.replace(/\.?js$/, "")])].filter((each) => each !== "");
};

const overlaps = (ids: ReadonlyArray<number>, set: ReadonlySet<number>) => ids.some((id) => set.has(id));

interface Pair {
  readonly target: PoolRepo;
  readonly candidate: Candidate;
  readonly targetNamed: Named;
  readonly candidateNamed: Named;
}

// The rules, tried in order. A candidate built for the repo, or one the repo is built for, is its ecosystem rather
// than a rival: terraform drops tfenv, and redux drops react.
const rules: ReadonlyArray<readonly [Drop, (pair: Pair) => boolean]> = [
  [
    "kind",
    ({ target, candidate }) => {
      const wanted = new Set(target.kinds.map(familyOf));
      return !candidate.kinds.some((kind) => wanted.has(familyOf(kind)));
    },
  ],
  ["owner", ({ target, candidate }) => candidate.owner.toLowerCase() === target.owner.toLowerCase()],
  [
    "name",
    ({ target, candidate }) => {
      const token = squashed(target.name).replace(/js$/, "");
      return token.length >= 3 && squashed(candidate.name).includes(token);
    },
  ],
  ["built-for", ({ candidate, targetNamed }) => overlaps(candidate.uses, targetNamed.members)],
  ["built-on", ({ target, candidateNamed }) => overlaps(target.uses, candidateNamed.members)],
];

// The first rule that drops the candidate, or null when it passes. `spelled` gives the origins a name spells. A caller
// that has not resolved names yet passes nothing, so only the rules that read the repos themselves apply.
export const judge = (
  target: PoolRepo,
  candidate: Candidate,
  spelled: (name: string) => Named = () => nothingNamed,
): Drop | null => {
  const pair = { target, candidate, targetNamed: spelled(target.name), candidateNamed: spelled(candidate.name) };
  return rules.find(([, drops]) => drops(pair))?.[0] ?? null;
};

const score = (candidate: Candidate, claims: boolean) =>
  candidate.distance -
  alternativeRule.devsWeight * Math.log10(candidate.devs + 1) -
  (claims ? alternativeRule.claimBonus : 0) +
  (candidate.statuses.length > 0 ? alternativeRule.stalePenalty : 0);

// The candidates that pass every rule, best first, the first `keep` of them with their reasons.
export const rank = (
  target: PoolRepo,
  candidates: ReadonlyArray<Candidate>,
  spelled: (name: string) => Named,
): Ranked => {
  const named = spelled(target.name);
  const passing = candidates
    .filter((candidate) => judge(target, candidate, spelled) === null)
    .map((candidate) => {
      const claims = overlaps(candidate.claims, named.comparisons);
      return { candidate, claims, score: score(candidate, claims) };
    })
    .sort((a, b) => a.score - b.score || a.candidate.id - b.candidate.id);
  return {
    passing: passing.length,
    kept: passing.slice(0, alternativeRule.keep).map(({ candidate, claims }, index) => ({
      candidate,
      place: index + 1,
      sharedKind: target.kinds.find((kind) => candidate.kinds.includes(kind)) ?? null,
      sharedTopics: target.topics
        .filter((topic) => candidate.topics.includes(topic))
        .slice(0, alternativeRule.sharedTopics),
      claims,
    })),
  };
};

// How close an alternative is, as a page says it.
export type Closeness = "close" | "near" | "related";
export const closeness = (distance: number): Closeness =>
  distance < 0.18 ? "close" : distance < 0.23 ? "near" : "related";
