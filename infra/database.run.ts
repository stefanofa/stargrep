import * as Neon from "@alchemy.run/neon";
import { databases } from "@stargrep/runtime/stage";
import * as Alchemy from "alchemy";
import * as RemovalPolicy from "alchemy/RemovalPolicy";
import * as Effect from "effect/Effect";
import { state } from "./state.ts";

export default Alchemy.Stack(
  "StargrepDatabase",
  { providers: Neon.providers(), state },
  Effect.gen(function* () {
    const { stage } = yield* Alchemy.Stack;
    if (stage !== "shared") {
      return yield* Effect.die(new Error(`Deploy the database stack only to stage "shared", not "${stage}"`));
    }
    const { previews } = databases;
    // Every preview's database is a branch of this project. Prod runs on its own server, in infra/host.
    const previewsUsEast = yield* Neon.Project(previews.logicalId, {
      name: previews.name,
      region: previews.region,
      pgVersion: previews.pgVersion,
      historyRetentionSeconds: previews.historyRetentionSeconds,
    }).pipe(RemovalPolicy.retain());
    return {
      previewsUsEastProjectId: previewsUsEast.projectId,
    };
  }),
);
