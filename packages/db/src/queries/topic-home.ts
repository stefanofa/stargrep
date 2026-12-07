const normalized = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");
const ownerPrefixes = ["get", "with", "the", "use"];
const ownerSuffixes = [
  "js",
  "lang",
  "hq",
  "io",
  "dev",
  "labs",
  "org",
  "project",
  "team",
  "ai",
  "app",
  "inc",
  "run",
  "sh",
  "land",
  "os",
  "engine",
  "server",
  "rs",
  "ml",
  "hub",
  "community",
];

// The owner's name without the words projects add to their org's, so withastro reads astro and rust-lang reads rust.
const ownerStem = (owner: string) => {
  let stem = normalized(owner);
  const prefix = ownerPrefixes.find((word) => stem.startsWith(word) && stem.length - word.length >= 3);
  if (prefix !== undefined) stem = stem.slice(prefix.length);
  const suffix = ownerSuffixes.find((word) => stem.endsWith(word) && stem.length - word.length >= 2);
  return suffix === undefined ? stem : stem.slice(0, -suffix.length);
};

// Whether the project's own org owns a repo: react/react for react, golang/go for go, withastro/astro for astro, but not
// jenkinsci/docker for docker.
export const ownsTopic = (owner: string, topic: string) => {
  const name = normalized(topic);
  const stem = ownerStem(owner);
  return normalized(owner) === name || stem === name || (stem.length >= 3 && name.startsWith(stem));
};

// A repo that may be a topic's home: one a Link decision made the topic's subject's own, or one named like the topic.
export interface HomeCandidate {
  readonly topic: string;
  readonly id: number;
  readonly owner: string;
  readonly devs: number;
  readonly stars: number;
  readonly linked: boolean;
  // How many synced developers star the repo in the topic's third place.
  readonly floor: number;
}

// How many times the next namesake's developers the project's own org's repo needs, and any other namesake.
const ownLead = 2;
const otherLead = 3;

// Each topic's home. A linked repo wins. Otherwise the repo named like the topic that the most synced developers star,
// ties by GitHub stars, is its home when it clearly leads the other repos named like it: by twice their developers
// when the project's own org owns it, and by three times when it would also place in the topic's top three otherwise.
// So hashicorp/packer, which carries no topics, beats gusztavvargadr/packer, a namesake such as jenkinsci/docker stands
// for no topic, and a word several popular repos are named, such as fonts, has no home.
export const pickHomes = (candidates: ReadonlyArray<HomeCandidate>): ReadonlyMap<string, number> => {
  const byTopic = Map.groupBy(candidates, ({ topic }) => topic);
  const homes = new Map<string, number>();
  for (const [topic, found] of byTopic) {
    const [first, second] = found.toSorted(
      (a, b) => Number(b.linked) - Number(a.linked) || b.devs - a.devs || b.stars - a.stars || a.id - b.id,
    );
    if (first === undefined) continue;
    const next = second?.devs ?? 0;
    const leads = ownsTopic(first.owner, topic)
      ? first.devs >= ownLead * next
      : first.devs >= first.floor && first.devs >= otherLead * next;
    if (first.linked || leads) homes.set(topic, first.id);
  }
  return homes;
};
