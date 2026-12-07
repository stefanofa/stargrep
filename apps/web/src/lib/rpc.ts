import { createORPCClient, ORPCError, ResponseError } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import type { ContractRouterClient, InferContractRouterOutputs } from "@orpc/contract";
import type { contract } from "@stargrep/api/contract";
import type { WireCode } from "@stargrep/api/errors";
import { createIsomorphicFn } from "@tanstack/react-start";
import { inProcess } from "../server/in-process.ts";

type Outputs = InferContractRouterOutputs<typeof contract>;
export type Viewer = Outputs["viewer"];
export type LibraryRepo = Outputs["library"]["repos"][number];
export type SearchResult = Outputs["search"]["results"][number];
export type SyncStatus = Outputs["syncStatus"];
export type StarLanguages = Outputs["starLanguages"];
export type SimilarRepos = Outputs["similarRepos"];
export type SimilarRepo = SimilarRepos["inStars"][number];
export type PublicConfig = Outputs["config"];
export type People = Outputs["people"];
export type Person = People["people"][number];
export type PeopleSort = People["sort"];
export type SimilarPerson = Outputs["similarPeople"]["people"][number];
export type Taste = Outputs["taste"];
export type Topic = Outputs["topic"];
export type TopicRepo = Topic["core"][number];
export type TopicPerson = Topic["people"][number];
export type TopicCount = Topic["related"][number];
export type TopicsList = Outputs["listTopics"];
export type Trending = Outputs["trending"];
export type TrendingPeriod = Trending["period"];
export type RepoPage = Outputs["repoPage"];
export type RepoPageAlternative = RepoPage["alternatives"][number];
export type EnrichmentProgress = SyncStatus["enrichment"];
export type OwnerType = NonNullable<LibraryRepo["ownerType"]>;
export type FollowingFeed = Outputs["followingFeed"];
export type FeedRepo = FollowingFeed["repos"][number];
export type FollowedPerson = Outputs["followedPeople"]["people"][number];
export type GitHubFollowing = Outputs["githubFollowing"];
export type MonthlyPicks = Outputs["monthlyPicks"];
export type Client = ContractRouterClient<typeof contract>;

let browser: Client | undefined;

export const api = createIsomorphicFn()
  .server(() => inProcess())
  .client((): Client => {
    browser ??= createORPCClient(new RPCLink({ url: "/rpc", origin: location.origin }));
    return browser;
  });

// The contract's code for a failure the API answered, or undefined for any other failure, such as a dropped connection.
// Only an error the contract defines arrives marked as defined. Prod's zone rate limit answers 429 with Cloudflare's own
// HTML page before the API sees the request, which says what the API's TOO_MANY_REQUESTS says.
export const wireCode = (error: unknown): WireCode | undefined => {
  if (error instanceof ORPCError) return error.defined ? (error.code as WireCode) : undefined;
  return error instanceof ResponseError && error.response.status === 429 ? "TOO_MANY_REQUESTS" : undefined;
};
