// Puts the secrets infra/host.run.ts generated on the database server, each in a file only root can read, then restarts
// what uses them. Run it after deploying that stack, and again after installing the server from scratch.
import { createHash } from "node:crypto";
import { $ } from "bun";
import { hostAddress, readHostOutput, sshOptions } from "./host-connection.ts";

const target = `root@${hostAddress}`;
const directory = "/var/lib/stargrep-secrets";
const output = await readHostOutput();

// R2 takes an API token as S3 credentials: its ID is the key, and the hash of its value is the secret.
const files = {
  "tunnel-token": output.tunnelToken.__redacted__,
  "database-password": output.databasePassword.__redacted__,
  "backup.env": [
    `PGBACKREST_REPO1_S3_BUCKET=${output.backupBucket}`,
    `PGBACKREST_REPO1_S3_ENDPOINT=${output.backupEndpoint}`,
    `PGBACKREST_REPO1_S3_KEY=${output.backupTokenId}`,
    `PGBACKREST_REPO1_S3_KEY_SECRET=${createHash("sha256").update(output.backupTokenValue.__redacted__).digest("hex")}`,
    `PGBACKREST_REPO1_CIPHER_PASS=${output.backupKey.__redacted__}`,
    "",
  ].join("\n"),
};

for (const [name, value] of Object.entries(files)) {
  const path = `${directory}/${name}`;
  // Over stdin, so no secret shows up in a process list on either machine.
  await $`ssh ${sshOptions} ${target} ${`umask 077 && mkdir -p ${directory} && cat > ${path}.new && mv ${path}.new ${path}`} < ${new Response(value)}`;
  console.log(`wrote ${path}`);
}
await $`ssh ${sshOptions} ${target} ${"systemctl restart postgresql stargrep-database stargrep-backup-setup cloudflared && systemctl is-active postgresql stargrep-database stargrep-backup-setup cloudflared"}`;
