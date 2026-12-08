import { Caller } from "@stargrep/api/caller";
import { IconHost } from "@stargrep/api/icon-host";
import type { AuthConfig } from "@stargrep/auth/config";
import { ModelAllowance, QueryPlanner, Search } from "@stargrep/core/search";
import { SyncRequests } from "@stargrep/core/stars";
import type * as Db from "@stargrep/db";
import type { BudgetShare } from "@stargrep/github/schemas";
import { type AiSetup, layerSearch } from "@stargrep/runtime/ai-key";
import * as DbRuntime from "@stargrep/runtime/db";
import * as Effect from "effect/Effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Ref from "effect/Ref";
import { layerSearchCache, layerSyncQueue } from "./adapters.ts";
import { layerCaller } from "./caller.ts";
import type { WebEnv } from "./env.ts";
import { layerOwnerLookup, layerRepoLookup } from "./github-lookups.ts";
import { layerRateLimiter } from "./rate-limiter.ts";
import { layerAuth, layerViewers } from "./viewers.ts";

const maxDatabaseConnections = 2;

const adopted = Ref.makeUnsafe(false);
const acceptedKeys = Ref.makeUnsafe(Option.none<Db.AcceptedKeys>());

// Work that runs after the response, such as a refresh of the accepted keys.
export type Background = Db.SharedKeys["background"];

const connectionString = (env: WebEnv) => Redacted.make(env.DATABASE.connectionString);

export interface RequestConfig {
  readonly ai: AiSetup;
  readonly budgetShare: BudgetShare;
  readonly auth: Option.Option<AuthConfig>;
}

const layerStorage = (
  env: WebEnv,
  { ai, budgetShare }: Pick<RequestConfig, "ai" | "budgetShare">,
  background: Background,
) =>
  Layer.mergeAll(SyncRequests.layer(budgetShare), FetchHttpClient.layer).pipe(
    Layer.provideMerge(Layer.merge(layerSyncQueue(env.SYNC_STARS), layerOwnerLookup(env.WORKER))),
    Layer.provideMerge(
      DbRuntime.layerDb({
        connectionString: connectionString(env),
        adopted,
        acceptedKeys: { cache: acceptedKeys, background },
        maxConnections: maxDatabaseConnections,
      }),
    ),
    Layer.provideMerge(layerSearch(ai)),
  );

export const layerRequest = (env: WebEnv, config: RequestConfig, request: Request, background: Background) =>
  Layer.mergeAll(
    Search.layer,
    layerRateLimiter(env),
    layerRepoLookup(env.WORKER),
    layerViewers(config.auth, request, connectionString(env)),
    Layer.succeed(IconHost, IconHost.of({ origin: new URL(request.url).origin })),
  ).pipe(
    Layer.provideMerge(QueryPlanner.layer),
    Layer.provideMerge(layerSearchCache(env.SEARCH_CACHE)),
    Layer.provideMerge(Layer.unwrap(Caller.use(({ key }) => Effect.succeed(ModelAllowance.layerMetered(key))))),
    Layer.provideMerge(layerCaller(env.CALLER_KEY, request)),
    Layer.provideMerge(layerStorage(env, config, background)),
  );

export const layerAuthRequest = (
  env: WebEnv,
  config: Omit<RequestConfig, "auth"> & { readonly auth: AuthConfig },
  request: Request,
  background: Background,
) =>
  layerAuth(config.auth, new URL(request.url).origin, connectionString(env)).pipe(
    Layer.provide(layerStorage(env, config, background)),
  );
