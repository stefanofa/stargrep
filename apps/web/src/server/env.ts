import type { WebsiteEnv } from "../../website.ts";
import type { OwnerWorker, RepoWorker } from "./github-lookups.ts";
import type { StarsWorker } from "./repo-stars.ts";

export interface WebEnv {
  readonly DATABASE: Hyperdrive;
  readonly SEARCH_CACHE: KVNamespace;
  readonly SYNC_STARS: Queue<unknown>;
  readonly SYNC_PER_CALLER: RateLimit;
  readonly SYNC_OVERALL: RateLimit;
  readonly SEARCH_PER_CALLER: RateLimit;
  readonly STARS_PER_CALLER: RateLimit;
  readonly WORKER: Fetcher & OwnerWorker & RepoWorker & StarsWorker;
  readonly ICONS: R2Bucket;
  readonly CALLER_KEY: string;
  readonly GITHUB_BUDGET_SHARE: string;
  readonly AI_GATEWAY_API_KEY?: string;
  readonly STARGREP_AI_PROVIDER?: string;
  readonly STARGREP_STAGE?: string;
}

type BindsWhatTheServerReads<Env extends WebEnv> = Env;

export type DeclaredEnv = BindsWhatTheServerReads<WebsiteEnv>;
