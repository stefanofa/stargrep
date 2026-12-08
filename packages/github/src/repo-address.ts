import * as Schema from "effect/Schema";
import { Login, RepoId, RepoName } from "./schemas.ts";

// GitHub follows a renamed or moved repo's old address to the repo, so one request answers where an address leads now.
export const query = `query RepoAddress($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) {
    databaseId
    name
    isPrivate
    owner { login }
  }
}`;

const Node = Schema.Struct({
  databaseId: RepoId,
  name: RepoName,
  isPrivate: Schema.Boolean,
  owner: Schema.Struct({ login: Login }),
});

export const Data = Schema.Struct({ repository: Schema.NullOr(Node) });

// A repo's current address.
export const RepoAddress = Schema.Struct({ id: RepoId, owner: Login, name: RepoName });
export type RepoAddress = typeof RepoAddress.Type;

export const toAddress = (node: typeof Node.Type): RepoAddress => ({
  id: node.databaseId,
  owner: node.owner.login,
  name: node.name,
});

// Crosses the RPC boundary between the Workers as plain data, the way OwnerReply does.
export const RepoReply = Schema.Union([
  Schema.TaggedStruct("Found", { repo: RepoAddress }),
  Schema.TaggedStruct("Missing", {}),
  Schema.TaggedStruct("Unavailable", { reason: Schema.Literals(["budget", "github"]) }),
]);
export type RepoReply = typeof RepoReply.Type;
