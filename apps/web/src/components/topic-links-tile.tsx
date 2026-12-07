import { Chip, Tile } from "@stargrep/ui";
import { Link } from "@tanstack/react-router";
import type { TopicCount } from "../lib/rpc.ts";
import { textLinkClass } from "./external-text-link.tsx";

const chipPlates = { none: "bg-card", light: "bg-[#ffffff]", dark: "bg-ink" } as const;

// A column of topic chips under a heading, each led by the topic's logo when it has one and opening its page, then a
// link to every topic.
export function TopicLinksTile({
  heading,
  label,
  topics,
}: {
  heading: string;
  label: string;
  topics: ReadonlyArray<Pick<TopicCount, "topic" | "icon">>;
}) {
  return (
    <Tile className="flex min-w-0 flex-col gap-3 px-5 pt-5 pb-5 sm:px-6 sm:pt-6 sm:pb-[22px]">
      <h2 className="font-display text-xl leading-7 font-semibold tracking-snug">{heading}</h2>
      <nav aria-label={label}>
        <ul className="flex flex-wrap gap-2">
          {topics.map(({ topic: name, icon }) => (
            <li key={name}>
              <Chip
                render={<Link to="/topics/$topic" params={{ topic: name }} />}
                className={`h-[30px] ${icon === null ? "px-3" : "gap-1.5 pr-3 pl-[3px]"}`}
              >
                {icon !== null && (
                  <img
                    src={icon.url}
                    alt=""
                    width={24}
                    height={24}
                    loading="lazy"
                    decoding="async"
                    className={`size-6 shrink-0 rounded-full object-cover outline-1 -outline-offset-1 outline-image-edge ${chipPlates[icon.plate]}`}
                  />
                )}
                {name}
              </Chip>
            </li>
          ))}
        </ul>
      </nav>
      <Link to="/topics" className={`${textLinkClass} self-start font-sans text-meta font-medium`}>
        all topics →
      </Link>
    </Tile>
  );
}
