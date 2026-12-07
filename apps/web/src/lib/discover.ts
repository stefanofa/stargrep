import { useSyncExternalStore } from "react";

// Discover's segments, each on its own address: /people, /topics and /trending.
export type Segment = "people" | "topics" | "trending";

// The cookie that remembers the segment this browser opened last.
export const segmentCookie = "stargrep-discover";

const remembered = ["topics", "trending"] as const;

// The segment this browser opened last, people until it opens another.
export const rememberedSegment = (cookies: string): Segment =>
  remembered.find((segment) => cookies.includes(`${segmentCookie}=${segment}`)) ?? "people";

const unwatched = () => () => {};

// The segment discover opens on. The server paints the one its cookie named, and the browser reads the cookie again on
// every render, so a segment opened since the page loaded counts.
export const useDiscoverSegment = (painted: Segment) =>
  useSyncExternalStore(
    unwatched,
    () => rememberedSegment(document.cookie),
    () => painted,
  );
