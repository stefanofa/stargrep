// Applies the pending migrations to production. The deploy runs it before it deploys the Workers that rely on them.
import { runMigrations, withPgExecutor } from "@alchemy.run/sql/Migrations";
import * as BunServices from "@effect/platform-bun/BunServices";
import { migrationsFolder } from "@stargrep/db/migrations";
import { databases } from "@stargrep/runtime/stage";
import * as Effect from "effect/Effect";
import { withProductionDatabase } from "./host-connection.ts";

await withProductionDatabase(databases.production, (config) =>
  // The server signs its own certificate, and SSH has already checked the server's identity.
  runMigrations({
    input: { dir: migrationsFolder },
    stamped: {},
    withExecutor: (apply) => withPgExecutor({ ...config, ssl: { rejectUnauthorized: false } }, apply),
  }).pipe(
    Effect.tap(({ hashes }) => Effect.log(`Production has all ${Object.keys(hashes).length} migrations`)),
    Effect.provide(BunServices.layer),
    Effect.runPromise,
  ),
);
