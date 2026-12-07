import { Chip, cn } from "@stargrep/ui";
import { Link } from "@tanstack/react-router";
import { useTopicPages } from "../lib/topic-links.ts";

// A GitHub topic and the topic page it leads to, or null when it has none.
export interface TopicLink {
  readonly topic: string;
  readonly page: string | null;
}

// Topics as chips. A topic with a page links to it, and any other stays text. `chip` sizes the chips and `className`
// spaces the list.
export function TopicChipList({
  topics,
  chip,
  className,
}: {
  topics: ReadonlyArray<TopicLink>;
  chip?: string;
  className?: string;
}) {
  return (
    <ul className={cn("flex flex-wrap gap-1.5", className)}>
      {topics.map(({ topic, page }) => (
        <li key={topic}>
          {page === null ? (
            <span className={cn("inline-flex h-8 items-center px-1.5 font-sans text-meta text-muted-foreground", chip)}>
              {topic}
            </span>
          ) : (
            <Chip render={<Link to="/topics/$topic" params={{ topic: page }} />} className={chip}>
              {topic}
            </Chip>
          )}
        </li>
      ))}
    </ul>
  );
}

// A repo's GitHub topics in its panel, once the API has said which of them have a page.
export function TopicChips({ topics }: { topics: ReadonlyArray<string> }) {
  const pageOf = useTopicPages(topics);
  if (topics.length === 0) return null;
  return (
    <section className="flex flex-col gap-2">
      <h3 className="font-display text-[20px] leading-6 font-semibold">topics</h3>
      <TopicChipList topics={topics.map((topic) => ({ topic, page: pageOf(topic) }))} />
    </section>
  );
}
