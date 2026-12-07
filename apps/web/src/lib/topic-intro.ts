import type { Topic, TopicRepo } from "./rpc.ts";
import { formatCount } from "./whose.ts";

const byPeople = (a: TopicRepo, b: TopicRepo) => b.devs - a.devs || (b.stars ?? 0) - (a.stars ?? 0);

// The topic's repos as people here star them, its own repo in its place among them.
export const rankedOf = ({ home, core }: Topic): ReadonlyArray<TopicRepo> =>
  home === null ? core : [...core, home].toSorted(byPeople);

const kindNames: Readonly<Record<string, string>> = {
  app: "apps",
  library: "libraries",
  framework: "frameworks",
  cli: "CLIs",
  plugin: "plugins",
  template: "templates",
  list: "lists",
  learning: "learning resources",
  dataset: "datasets",
  model: "models",
  config: "configs",
  database: "databases",
  "system-software": "system software",
};

const and = (words: ReadonlyArray<string>) =>
  words.length < 2 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;

// The fewest values, at most `most`, that more than half of the repos with a value share, or none when no such few
// do. A sentence says "mainly" only of these.
const mainly = (values: ReadonlyArray<string | null>, most: number): ReadonlyArray<string> => {
  const known = values.filter((value): value is string => value !== null);
  if (known.length < 6) return [];
  const counts = new Map<string, number>();
  for (const value of known) counts.set(value, (counts.get(value) ?? 0) + 1);
  const ordered = [...counts].toSorted(([, a], [, b]) => b - a);
  let covered = 0;
  for (const [index, [, count]] of ordered.slice(0, most).entries()) {
    covered += count;
    if (covered * 2 > known.length) return ordered.slice(0, index + 1).map(([value]) => value);
  }
  return [];
};

// What the repos people here star most mainly are and what they're written in, when most of them share a few kinds or
// languages. Every word comes from the repos' own kinds and GitHub languages.
export const topicMix = (topic: Topic): string | null => {
  const ranked = rankedOf(topic);
  const kinds = mainly(
    ranked.map(({ kind }) => (kind === null ? null : (kindNames[kind] ?? null))),
    2,
  );
  const languages = mainly(
    ranked.map(({ language }) => language),
    3,
  );
  const lead = `The ${topic.topic} repos people here star most`;
  if (kinds.length > 0 && languages.length > 0) return `${lead} are mainly ${and(kinds)} in ${and(languages)}.`;
  if (kinds.length > 0) return `${lead} are mainly ${and(kinds)}.`;
  if (languages.length > 0) return `${lead} are written mainly in ${and(languages)}.`;
  return null;
};

export interface TopicHead {
  readonly title: string;
  readonly description: string;
}

// The longest title and description that search results show whole, about 60 and 160 characters.
const titleLimit = 60;
const descriptionLimit = 160;

const fits = (limit: number, options: ReadonlyArray<string>) =>
  options.find((option) => option.length <= limit) ?? options.at(-1) ?? "";

// A topic page's title and description for search results: what the page ranks and by whom, GitHub's own words for
// the topic when it has them, and the repos that lead it.
export const topicHead = (topic: Topic, site: string): TopicHead => {
  const name = topic.topic;
  const title = fits(titleLimit, [
    `${name} GitHub repos, ranked by developers' stars · ${site}`,
    `${name} GitHub repos, ranked by developers' stars`,
    `${name} GitHub repos · ${site}`,
    `${name} GitHub repos`,
  ]);
  const leaders = rankedOf(topic).map(({ owner, name: repo }) => `${owner}/${repo}`);
  const ranking = (count: number) =>
    `${name} repos ranked by how many developers star them, led by ${and(leaders.slice(0, count))}.`;
  const search = `Search all ${formatCount(topic.repos)} in plain words.`;
  const about = topic.about === null ? [] : [topic.about];
  const description = fits(
    descriptionLimit,
    [
      ...[3, 2, 1].flatMap((count) => [
        [...about, ranking(count), search],
        [...about, ranking(count)],
      ]),
      ...[3, 2, 1].map((count) => [ranking(count), search]),
      [ranking(1)],
    ].map((sentences) => sentences.join(" ")),
  );
  return { title, description };
};
