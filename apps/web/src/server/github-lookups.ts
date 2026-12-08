import { RepoLookup, RepoLookupFailed } from "@stargrep/api/repo-lookup";
import { OwnerLookup } from "@stargrep/core/stars";
import { OwnerReply } from "@stargrep/github/owner";
import { RepoReply } from "@stargrep/github/repo-address";
import type { Login, RepoName } from "@stargrep/github/schemas";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

const lookupTimeout = "5 seconds";

export interface OwnerWorker {
  readonly lookupOwner: (login: string) => Promise<unknown>;
}

export interface RepoWorker {
  readonly lookupRepo: (owner: string, name: string) => Promise<unknown>;
}

type Reason = OwnerLookup.OwnerLookupFailed["reason"];

// Asks the main Worker and decodes its plain reply. Anything else, such as Alchemy's RPC error envelope, fails as an
// invalid reply.
const ask = <A, E>(
  call: () => Promise<unknown>,
  reply: Schema.Codec<A, unknown>,
  failed: (reason: Reason) => E,
): Effect.Effect<A, E> =>
  Effect.tryPromise({ try: call, catch: () => failed("transport") }).pipe(
    Effect.timeoutOrElse({ duration: lookupTimeout, orElse: () => Effect.fail(failed("timeout")) }),
    Effect.flatMap((raw) =>
      Schema.decodeUnknownEffect(reply)(raw).pipe(Effect.mapError(() => failed("reply-invalid"))),
    ),
  );

const ownerFailed = (reason: Reason) => new OwnerLookup.OwnerLookupFailed({ reason });
const repoFailed = (reason: Reason) => new RepoLookupFailed({ reason });

export const layerOwnerLookup = (worker: OwnerWorker) =>
  Layer.succeed(
    OwnerLookup.OwnerLookup,
    OwnerLookup.OwnerLookup.of({
      lookup: Effect.fn("OwnerLookup.lookup")(function* (login: Login) {
        const reply = yield* ask(() => worker.lookupOwner(login), OwnerReply, ownerFailed);
        switch (reply._tag) {
          case "Found":
            return Option.some(reply.owner);
          case "Missing":
            return Option.none();
          case "Unavailable":
            return yield* ownerFailed(reply.reason);
        }
      }),
    }),
  );

export const layerRepoLookup = (worker: RepoWorker) =>
  Layer.succeed(
    RepoLookup,
    RepoLookup.of({
      lookup: Effect.fn("RepoLookup.lookup")(function* (owner: Login, name: RepoName) {
        const reply = yield* ask(() => worker.lookupRepo(owner, name), RepoReply, repoFailed);
        switch (reply._tag) {
          case "Found":
            return Option.some(reply.repo);
          case "Missing":
            return Option.none();
          case "Unavailable":
            return yield* repoFailed(reply.reason);
        }
      }),
    }),
  );
