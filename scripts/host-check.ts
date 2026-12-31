// Fails when production's database server needs a person: a backup or its restore test is late, changes are not reaching
// the backup, the disk is filling up, or its NixOS release is about to lose support. A workflow runs it daily, and
// GitHub emails the failure.
import pg from "pg";
import { withProductionDatabase } from "./host-connection.ts";

const lock = await Bun.file(new URL("../infra/host/flake.lock", import.meta.url)).json();
const release: string = lock.nodes.nixpkgs.original.ref.replace("nixos-", "");

const problems = await withProductionDatabase(async (config) => {
  const client = new pg.Client({ ...config, ssl: { rejectUnauthorized: false } });
  await client.connect();
  try {
    const { rows } = await client.query<{ name: string; hours: number; used: number | null }>(`
      select name, (extract(epoch from now() - passed_at) / 3600)::float8 as hours, used from ops.checks
      union all
      select 'archive', (extract(epoch from now() - last_archived_time) / 3600)::float8, null from pg_stat_archiver
    `);
    const check = (name: string) => rows.find((row) => row.name === name);
    const limits = [
      ["The last backup", check("backup")?.hours ?? Number.POSITIVE_INFINITY, 30],
      ["The last restore test", check("restore")?.hours ?? Number.POSITIVE_INFINITY, 24 * 8],
      ["The last change shipped to the backup", check("archive")?.hours ?? Number.POSITIVE_INFINITY, 2],
      ["The last system update", check("update")?.hours ?? Number.POSITIVE_INFINITY, 24 * 3],
      ["The last disk reading", check("disk")?.hours ?? Number.POSITIVE_INFINITY, 2],
    ] as const;
    const late = limits.flatMap(([what, age, limit]) => {
      console.log(`${what}: ${age.toFixed(1)} hours ago, at most ${limit}`);
      return age > limit ? [`${what} is ${age.toFixed(1)} hours old.`] : [];
    });
    const used = check("disk")?.used ?? 100;
    console.log(`Disk used: ${used}%`);

    // Release 26.11 gets security fixes until the end of June 2027, and 27.05 is out a month earlier. Nightly updates
    // would go on without fixes after that, so this asks for the move when that last month starts.
    const { rows: due } = await client.query<{ day: string; reached: boolean }>(
      "select day::date::text as day, now() >= day as reached from (select to_date('20' || $1, 'YYYY.MM') + interval '7 months' as day) move",
      [release],
    );
    console.log(`NixOS ${release}: move to the next release from ${due[0]?.day}`);

    return [
      ...late,
      ...(used > 80 ? [`The disk is ${used}% full.`] : []),
      ...(due[0]?.reached ? [`NixOS ${release} is about to lose support. Move infra/host to the next release.`] : []),
    ];
  } finally {
    await client.end();
  }
});

if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}
