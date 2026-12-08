import type { RepoAddress } from "@stargrep/github/repo-address";
import type { Login, RepoName } from "@stargrep/github/schemas";
import * as Context from "effect/Context";
import type * as Effect from "effect/Effect";
import type * as Option from "effect/Option";
import * as Schema from "effect/Schema";

export class RepoLookupFailed extends Schema.TaggedError<RepoLookupFailed, { readonly brand: unique symbol }>()(
  "RepoLookupFailed",
  {
    reason: Schema.Literals(["budget", "github", "transport", "timeout", "reply-invalid"]),
  },
) {
  override get message(): string {
    return `Looking up a GitHub repo address failed at ${this.reason}`;
  }
}

export class RepoLookup extends Context.Service<
  RepoLookup,
  {
    // Where GitHub says the address leads now, following renames and moves. None when no public repo is there.
    readonly lookup: (owner: Login, name: RepoName) => Effect.Effect<Option.Option<RepoAddress>, RepoLookupFailed>;
  }
>()("@stargrep/api/repo-lookup/RepoLookup") {}
