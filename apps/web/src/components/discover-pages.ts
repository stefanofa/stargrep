// Discover's people and topics segments ship as one chunk, so switching between them loads nothing, and the landing
// entry, which names every chunk a route loads, names one. Trending takes the head from here as well: a head in a chunk
// of its own split the landing entry and cost it about 2 KB.

export { DiscoverHead, discoverBody } from "./discover-head.tsx";
export { firstPeople, PeoplePage } from "./people-page.tsx";
export { firstTopics, TopicsPage } from "./topics-page.tsx";
