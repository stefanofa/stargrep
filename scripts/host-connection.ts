import { databases } from "@stargrep/runtime/stage";
import { $ } from "bun";
import facts from "../infra/host/facts.json";

const infra = new URL("../infra", import.meta.url).pathname;
export const hostAddress = facts.publicAddress;
export const sshOptions = [
  "-o",
  "StrictHostKeyChecking=yes",
  "-o",
  `UserKnownHostsFile=${infra}/host/keys/known_hosts`,
  "-o",
  "HostKeyAlias=puffin",
  "-o",
  "BatchMode=yes",
];

interface Secret {
  readonly __redacted__: string;
}

interface HostOutput {
  readonly tunnelToken: Secret;
  readonly databasePassword: Secret;
  readonly backupBucket: string;
  readonly backupEndpoint: string;
  readonly backupKey: Secret;
  readonly backupTokenId: string;
  readonly backupTokenValue: Secret;
}

// What infra/host.run.ts made, from the account's Alchemy state.
export const readHostOutput = async (): Promise<HostOutput> => {
  const text = await $`bunx alchemy state read StargrepHost/shared/output`.cwd(infra).quiet().text();
  const start = text.search(/^\{/m);
  if (start < 0) throw new Error("The host stack has no output. Deploy infra/host.run.ts first.");
  return JSON.parse(text.slice(start));
};

const localPort = 55432;

const listening = async () => {
  try {
    const socket = await Bun.connect({ hostname: "127.0.0.1", port: localPort, socket: { data() {} } });
    socket.end();
    return true;
  } catch {
    return false;
  }
};

// Opens an SSH forward to the production database for the scope of `use`. The server gives the `migrate` user no shell
// and lets it reach nothing but Postgres. HOST_MIGRATE_KEY_FILE names its private key.
export const withProductionDatabase = async <A>(
  use: (config: { host: string; port: number; database: string; user: string; password: string }) => Promise<A>,
) => {
  const keyFile = process.env.HOST_MIGRATE_KEY_FILE;
  if (!keyFile) throw new Error("Set HOST_MIGRATE_KEY_FILE to the private key of the server's migrate user.");
  const { databasePassword } = await readHostOutput();
  if (await listening()) throw new Error(`Port ${localPort} is taken, so this could reach the wrong database.`);
  const forward = Bun.spawn(
    [
      "ssh",
      ...sshOptions,
      ...["-i", keyFile, "-o", "IdentitiesOnly=yes", "-o", "ExitOnForwardFailure=yes", "-o", "ServerAliveInterval=15"],
      ...[
        "-N",
        "-L",
        `127.0.0.1:${localPort}:${facts.databaseAddress}:${facts.databasePort}`,
        `migrate@${hostAddress}`,
      ],
    ],
    { stdout: "ignore", stderr: "inherit" },
  );
  try {
    for (let attempt = 0; !(await listening()); attempt++) {
      if (forward.exitCode !== null || attempt === 100)
        throw new Error("The SSH forward to the database did not open.");
      await Bun.sleep(200);
    }
    return await use({
      host: "127.0.0.1",
      port: localPort,
      database: databases.production.name,
      user: databases.production.user,
      password: databasePassword.__redacted__,
    });
  } finally {
    forward.kill();
    await forward.exited;
  }
};
