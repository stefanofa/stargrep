// Fails when production's database server needs a person: a backup or its restore test is late, changes are not reaching
// the backup, or the disk is filling up. A workflow runs it daily, and GitHub emails the failure.
import { databases } from "@stargrep/runtime/stage";
import pg from "pg";
import { withProductionDatabase } from "./host-connection.ts";

const problems = await withProductionDatabase(databases.production, async (config) => {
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
    return used > 80 ? [...late, `The disk is ${used}% full.`] : late;
  } finally {
    await client.end();
  }
});

if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}
