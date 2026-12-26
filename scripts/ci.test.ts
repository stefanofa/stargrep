import { describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

type Job = {
  readonly needs?: string;
  readonly if?: string;
  readonly steps: ReadonlyArray<{ readonly id?: string; readonly run?: string }>;
};

const ci = Bun.YAML.parse(readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8")) as {
  readonly jobs: Record<string, Job>;
};

const dir = mkdtempSync(join(tmpdir(), "ci-step-"));
// Answers `gh api <path> --jq <filter>` from GH_REPLIES, and fails for a path it does not hold.
writeFileSync(
  join(dir, "gh"),
  `#!/bin/bash\nset -eo pipefail\njq -ce --arg path "$2" '.[$path] // empty' <<<"$GH_REPLIES" | jq -r "$4"\n`,
);
chmodSync(join(dir, "gh"), 0o755);

const tree = "a".repeat(40);
const api = "repos/stefanofa/stargrep";
const landed = { [`${api}/git/commits/landed`]: { tree: { sha: tree } } };
const artifact = (id: number, from = 1, expired = false) => ({
  expired,
  workflow_run: { id, repository_id: 1, head_repository_id: from },
});
const recorded = (...artifacts: ReadonlyArray<ReturnType<typeof artifact>>) => ({
  ...landed,
  [`${api}/actions/artifacts?name=tested-tree-${tree}`]: { artifacts },
});
const run = (id: number, result: { path?: string; event?: string; conclusion?: string | null } = {}) => ({
  [`${api}/actions/runs/${id}`]: {
    path: ".github/workflows/ci.yml",
    event: "pull_request",
    conclusion: "success",
    ...result,
  },
});

const find = (replies: Record<string, unknown>) => {
  const script = ci.jobs.tested?.steps.find((step) => step.id === "find")?.run;
  if (script === undefined) throw new Error("ci.yml has no step that finds a tested tree");
  writeFileSync(join(dir, "step.sh"), script);
  writeFileSync(join(dir, "output"), "");
  const { exitCode } = Bun.spawnSync(["bash", "--noprofile", "--norc", "-eo", "pipefail", join(dir, "step.sh")], {
    env: {
      PATH: `${dir}:${process.env.PATH}`,
      GITHUB_REPOSITORY: "stefanofa/stargrep",
      GITHUB_SHA: "landed",
      GITHUB_OUTPUT: join(dir, "output"),
      GH_REPLIES: JSON.stringify(replies),
    },
  });
  return { exitCode, output: readFileSync(join(dir, "output"), "utf8").trim() };
};

describe("ci on main", () => {
  test.each([
    ["the run that passed on the landed tree", { ...recorded(artifact(7)), ...run(7) }, "run=7"],
    [
      "a passing run behind a failed one",
      { ...recorded(artifact(6), artifact(7)), ...run(6, { conclusion: "failure" }), ...run(7) },
      "run=7",
    ],
    ["nothing when no run recorded the tree", recorded(), ""],
    ["nothing from a run still going", { ...recorded(artifact(7)), ...run(7, { conclusion: null }) }, ""],
    ["nothing from another workflow", { ...recorded(artifact(7)), ...run(7, { path: ".github/workflows/x.yml" }) }, ""],
    ["nothing from a push run", { ...recorded(artifact(7)), ...run(7, { event: "push" }) }, ""],
    ["nothing from a fork", { ...recorded(artifact(7, 2)), ...run(7) }, ""],
    ["nothing from an expired record", { ...recorded(artifact(7, 1, true)), ...run(7) }, ""],
    ["nothing when GitHub answers no request", {}, ""],
    ["nothing when GitHub cannot list the records", landed, ""],
    ["nothing when GitHub cannot read the run", recorded(artifact(7)), ""],
  ])("finds %s", (_, replies, output) => {
    expect(find(replies)).toEqual({ exitCode: 0, output });
  });

  test("every other job runs unless that run was found, and also when the lookup was skipped or failed", () => {
    const { tested, ...jobs } = ci.jobs;
    expect(tested?.if).toBe("github.event_name == 'push'");
    expect(Object.keys(jobs).sort()).toEqual(["budget", "lint", "recall", "test", "typecheck", "worker-test"]);
    for (const [name, job] of Object.entries(jobs)) {
      expect([name, job.needs, job.if]).toEqual([name, "tested", "${{ !cancelled() && !needs.tested.outputs.run }}"]);
    }
  });
});
