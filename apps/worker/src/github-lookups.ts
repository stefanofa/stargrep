import type { GitHubError } from "@stargrep/github/errors";
import * as GitHub from "@stargrep/github/github";
import { OwnerReply } from "@stargrep/github/owner";
import { RepoReply } from "@stargrep/github/repo-address";
import { Login, RepoName } from "@stargrep/github/schemas";
import * as Effect from "effect/Effect";
import type * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

// The web Worker's only ways to GitHub, as RPC methods the internet cannot reach. The token stays in GitHubGate. They
// never fail, so the caller decodes a reply instead of an RPC error envelope.

const decodeLogin = Schema.decodeUnknownEffect(Login);
const decodeAddress = Schema.decodeUnknownEffect(Schema.Tuple([Login, RepoName]));
const encodeOwnerReply = Schema.encodeEffect(OwnerReply);
const encodeRepoReply = Schema.encodeEffect(RepoReply);

const missing = { _tag: "Missing" } as const;

type Unavailable = Extract<OwnerReply | RepoReply, { readonly _tag: "Unavailable" }>;

const unavailable =
  (lookup: string) =>
  (error: GitHubError): Effect.Effect<Unavailable> =>
    error._tag === "TokenBudgetExhausted" || error._tag === "RateLimited"
      ? Effect.succeed({ _tag: "Unavailable", reason: "budget" })
      : Effect.logWarning(`${lookup} lookup failed`, { failure: error._tag }).pipe(
          Effect.as<Unavailable>({ _tag: "Unavailable", reason: "github" }),
        );

export const lookupOwner = <R>(github: Layer.Layer<GitHub.GitHub, never, R>) =>
  Effect.fn("Worker.lookupOwner")(function* (login: unknown) {
    const reply = yield* decodeLogin(login).pipe(
      Effect.flatMap((valid) =>
        GitHub.GitHub.use((client) => client.owner(valid)).pipe(
          Effect.map(
            Option.match({
              onNone: (): OwnerReply => missing,
              onSome: (owner): OwnerReply => ({ _tag: "Found", owner }),
            }),
          ),
          Effect.catch(unavailable("Owner")),
          Effect.provide(github),
        ),
      ),
      Effect.catchTags({ SchemaError: () => Effect.succeed(missing) }),
    );
    return yield* Effect.orDie(encodeOwnerReply(reply));
  });

// Where a repo address leads now, for a repo page asked for under a name Stargrep has not seen.
export const lookupRepo = <R>(github: Layer.Layer<GitHub.GitHub, never, R>) =>
  Effect.fn("Worker.lookupRepo")(function* (owner: unknown, name: unknown) {
    const reply = yield* decodeAddress([owner, name]).pipe(
      Effect.flatMap(([validOwner, validName]) =>
        GitHub.GitHub.use((client) => client.repoAddress(validOwner, validName)).pipe(
          Effect.map(
            Option.match({ onNone: (): RepoReply => missing, onSome: (repo): RepoReply => ({ _tag: "Found", repo }) }),
          ),
          Effect.catch(unavailable("Repo")),
          Effect.provide(github),
        ),
      ),
      Effect.catchTags({ SchemaError: () => Effect.succeed(missing) }),
    );
    return yield* Effect.orDie(encodeRepoReply(reply));
  });
