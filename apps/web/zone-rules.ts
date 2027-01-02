import * as Cloudflare from "@alchemy.run/cloudflare";
import { zone } from "@stargrep/worker/domain";
import { adopt } from "alchemy/AdoptPolicy";
import * as Effect from "effect/Effect";
import { apiPrefixes } from "./src/server/api-prefixes.ts";
import { uncrawled } from "./src/server/robots.ts";

// The rule counts the paths a script calls, the API and sign-in. Assets are served before any Worker runs, and /icons
// answers from the Workers cache or R2. A page renders in the Worker on every request, but it calls the API in process,
// where the Workers rate limit bindings still count the searches and star pages it asks for. The Free plan allows one
// rate limiting rule that matches on the path without regular expressions, counts each IP per data center over 10
// seconds, and blocks for 10 seconds. docs/architecture.md "Limits" says how the threshold was measured.
const apiRateLimit = {
  ref: "stargrep_api_rate_limit",
  description: "Block one IP's flood of API and sign-in requests before it reaches a Worker",
  expression: Object.values(apiPrefixes)
    .map((prefix) => `(http.request.uri.path eq "${prefix}" or http.request.uri.path wildcard "${prefix}/*")`)
    .join(" or "),
  action: "block",
  ratelimit: {
    characteristics: ["cf.colo.id", "ip.src"],
    period: 10,
    requestsPerPeriod: 150,
    mitigationTimeout: 10,
  },
} satisfies Cloudflare.Ruleset.Rule;

export const apiRateLimitRuleset: Omit<Cloudflare.Ruleset.RulesetProps, "zone"> = {
  name: "stargrep-api-rate-limit",
  phase: "http_ratelimit",
  rules: [apiRateLimit],
};

// A person's page links to each of its filters, days, and repos, so a crawler that follows them all renders one person's
// stars thousands of ways, each a page no cache has seen.
const filtered = `starts_with(http.request.uri.path, "/@") and any(http.request.uri.args.names[*] in {${uncrawled
  .map((param) => `"${param}"`)
  .join(" ")}})`;

// Meta's crawler asks for these addresses though robots.txt disallows them. Cloudflare counts it among the bots the
// check below lets through.
const blockMetaCrawler = {
  ref: "stargrep_filters_meta_crawler",
  description: "Block Meta's crawler from the addresses robots.txt disallows",
  expression: `${filtered} and http.user_agent contains "meta-externalagent"`,
  action: "block",
} satisfies Cloudflare.Ruleset.Rule;

// Who passes the checks below without one: a bot Cloudflare verifies, such as one that draws link previews, a signed-in
// session, and whoever follows a link from another site.
const unknownVisitor = [
  "not cf.client.bot",
  'not http.cookie contains "better-auth.session_token="',
  'not any(http.request.headers["sec-fetch-site"][*] eq "cross-site")',
].join(" and ");

// A scraper on thousands of home networks sends a real browser's headers, so Cloudflare checks the browser itself. In
// the page, a filter or a repo panel changes the address without asking for a page, so a visitor meets the check only
// by opening or reloading such an address.
const checkFilters = {
  ref: "stargrep_filters_check",
  description: "Check the browser of whoever opens an address robots.txt disallows",
  expression: `${filtered} and ${unknownVisitor}`,
  action: "managed_challenge",
} satisfies Cloudflare.Ruleset.Rule;

// A scraper on Alibaba Cloud's servers, AS45102, opens every page as Chrome. People rarely browse from a data center, so
// a page opened from there gets the check. Only a browser opening a page names a document as what it fetches, so the
// API, MCP, and tools that say what they are never meet it.
const checkScraperNetwork = {
  ref: "stargrep_scraper_network_check",
  description: "Check the browser of whoever opens a page from Alibaba Cloud's servers",
  expression: `ip.src.asnum eq 45102 and any(http.request.headers["sec-fetch-dest"][*] eq "document") and ${unknownVisitor}`,
  action: "managed_challenge",
} satisfies Cloudflare.Ruleset.Rule;

export const filterRuleset: Omit<Cloudflare.Ruleset.RulesetProps, "zone"> = {
  name: "stargrep-filters",
  phase: "http_request_firewall_custom",
  rules: [blockMetaCrawler, checkFilters, checkScraperNetwork],
};

// The zone resource only adopts the zone so the rulesets can name it. Zones default to retain, so a destroy leaves it.
export const ZoneRules = Effect.gen(function* () {
  const zoneResource = yield* Cloudflare.Zone.Zone("Zone", { name: zone }).pipe(adopt(true));
  yield* Cloudflare.Ruleset.Ruleset("ApiRateLimit", { zone: zoneResource, ...apiRateLimitRuleset });
  yield* Cloudflare.Ruleset.Ruleset("Filters", { zone: zoneResource, ...filterRuleset });
});
