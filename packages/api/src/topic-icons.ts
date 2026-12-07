import * as Db from "@stargrep/db";
import { maxIconSize } from "./contract.ts";
import { type IconHost, iconUrl, logoPrefix } from "./icon-host.ts";
import { topicLogos } from "./topic-logos.gen.ts";

// Homes an owner rule lets through whose icon is another project's.
const blockedHomeIcons = new Set(["crontab", "e2e", "spider", "video", "webui"]);

export interface TopicIcon {
  readonly url: string;
  readonly plate: "none" | "light" | "dark";
  readonly size: number;
}

// A topic's icon: its curated logo, else its home repo's icon when the project's own org owns that repo, else none.
export const topicIcon = (host: IconHost["Service"], topic: string, home: Db.TopicHome | null): TopicIcon | null => {
  const logo = topicLogos[topic];
  if (logo !== undefined)
    return { url: iconUrl(host, `${logoPrefix}${logo.key}`), plate: logo.plate, size: maxIconSize };
  if (home === null || home.icon === null || blockedHomeIcons.has(topic) || !Db.ownsTopic(home.owner, topic))
    return null;
  return { url: iconUrl(host, home.icon.key), plate: home.icon.plate, size: home.icon.size };
};
