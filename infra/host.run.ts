import * as Cloudflare from "@alchemy.run/cloudflare";
import { databases } from "@stargrep/runtime/stage";
import * as Alchemy from "alchemy";
import * as Output from "alchemy/Output";
import * as RemovalPolicy from "alchemy/RemovalPolicy";
import * as Effect from "effect/Effect";
import { state } from "./state.ts";

// What production's database server in infra/host needs from Cloudflare: the tunnel it dials out through, the private
// service Hyperdrive reaches Postgres by, and the bucket its backups go to. An operator deploys it, since CI holds no
// key that could mint tokens or reach the server, and `bun scripts/host-secrets.ts` puts the secrets on the server.
export default Alchemy.Stack(
  "StargrepHost",
  { providers: Cloudflare.providers(), state },
  Effect.gen(function* () {
    const { stage } = yield* Alchemy.Stack;
    if (stage !== "shared") {
      return yield* Effect.die(new Error(`Deploy the host stack only to stage "shared", not "${stage}"`));
    }
    const { accountId } = yield* yield* Cloudflare.CloudflareEnvironment;
    const { address, port } = databases.production;

    const tunnel = yield* Cloudflare.Tunnel.Tunnel("Tunnel", { name: "stargrep-database" }).pipe(
      RemovalPolicy.retain(),
    );
    const service = yield* Cloudflare.Connectivity.DirectoryService("Postgres", {
      name: "stargrep-database",
      type: "tcp",
      tcpPort: port,
      appProtocol: "postgresql",
      host: { ipv4: address, network: { tunnelId: tunnel.tunnelId } },
      // The server signs its own certificate. The last hop it covers stays on the server, inside the tunnel's encryption.
      tlsSettings: { certVerificationMode: "disabled" },
    }).pipe(RemovalPolicy.retain());
    const password = yield* Alchemy.Random("DatabasePassword").pipe(RemovalPolicy.retain());

    const backups = yield* Cloudflare.R2.Bucket("Backups", {
      name: "stargrep-database-backups",
      locationHint: "wnam",
    }).pipe(RemovalPolicy.retain());
    // Without this key the backups cannot be read, so it stays when the stack goes.
    const backupKey = yield* Alchemy.Random("BackupKey").pipe(RemovalPolicy.retain());
    const backupToken = yield* Cloudflare.ApiToken.AccountApiToken("BackupToken", {
      name: "stargrep database backups",
      accountId,
      policies: [
        {
          effect: "allow",
          permissionGroups: ["Workers R2 Storage Bucket Item Read", "Workers R2 Storage Bucket Item Write"],
          resources: backups.bucketName.pipe(
            Output.map((name) => ({ [`com.cloudflare.edge.r2.bucket.${accountId}_default_${name}`]: "*" })),
          ),
        },
      ],
    });

    return {
      serviceId: service.serviceId,
      tunnelToken: tunnel.token,
      databasePassword: password.text,
      backupBucket: backups.bucketName,
      backupEndpoint: `${accountId}.r2.cloudflarestorage.com`,
      backupKey: backupKey.text,
      backupTokenId: backupToken.tokenId,
      backupTokenValue: backupToken.value,
    };
  }),
);
