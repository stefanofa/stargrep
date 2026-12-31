import { zone } from "@stargrep/worker/domain";

// Only prod's own host is for search engines. Previews serve on the same zone, so a page anywhere else says noindex.
export const indexable = (url: string) => new URL(url).hostname === zone;

// The params that open a repo panel, filter a list, or change how it reads. Every page names its own path as canonical
// without them, so crawling each one costs a fetch and finds nothing new. A search, ?q=, stays crawlable, since a shared
// search is how most links reach a person's page, and so does the landing's ?user=. robots.txt asks crawlers to leave
// them out, and prod's zone turns away the ones that don't, so this module imports nothing a deploy can't load.
export const uncrawled = ["repo", "lang", "archived", "starred", "topic", "sort", "view", "months", "period", "error"];

export const withRobots = (request: Request, response: Response) => {
  if (!indexable(request.url)) response.headers.set("x-robots-tag", "noindex, nofollow");
  return response;
};
