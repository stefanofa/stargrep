import { expect, test } from "bun:test";
import { redirectAllowed } from "@stargrep/auth/auth";
import { authConfig, names } from "@stargrep/auth/config";
import { stageSettings } from "@stargrep/runtime/stage";
import { previewHostBinding, settings } from "@stargrep/worker/stage";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { declare, previewEnv, prodEnv } from "./declare-app.ts";
import { inStage } from "./test-stage.ts";

test("production retains its database, region, placement, and resource lifetime policies", () => {
  expect(inStage("prod")(settings)).toEqual({
    stage: "prod",
    production: true,
    defaultServerToken: "app",
    database: { name: "stargrep", user: "stargrep" },
    placement: { region: "gcp:us-west2" },
    retain: true,
    debug: false,
    crons: true,
    defaultAiProvider: "gateway",
  });
});

test("preview and local stages use the preview project and disposable resources", () => {
  for (const stage of ["pr-1", "dev_stefano"])
    expect(stageSettings(stage)).toMatchObject({
      production: false,
      defaultServerToken: "pat",
      retain: false,
      debug: true,
      database: {
        logicalId: "ProjectPreviewsUsEast",
        name: "stargrep-previews-us-east",
        region: "aws-us-east-1",
        historyRetentionSeconds: 0,
        expiryDays: 14,
        maxCompute: 1,
      },
      placement: { region: "aws:us-east-1" },
    });
});

// The debug Worker's hourly cron only logs, so it may run on a preview.
test("a preview's main Worker schedules no crons, so its database sleeps, and other stages schedule them", async () => {
  const scheduled = async (stage: string, env: Readonly<Record<string, string>>) => {
    const { bindings } = await Effect.runPromise(declare(stage, env));
    return new Set(bindings.Worker?.flatMap(({ data }) => data.crons ?? []));
  };
  expect(await scheduled("pr-1", previewEnv)).toEqual(new Set());
  for (const [stage, env] of [
    ["dev_stefano", previewEnv],
    ["prod", prodEnv],
  ] as const)
    expect((await scheduled(stage, env)).size).toBe(6);
});

test("previews default to the stand-in models, and local stages and prod to the gateway", () => {
  expect(["pr-1", "dev_stefano", "prod"].map((stage) => stageSettings(stage).defaultAiProvider)).toEqual([
    "fake",
    "gateway",
    "gateway",
  ]);
});

test("the deploy's preview-host allowlist survives the auth config binding", async () => {
  const config = Option.getOrThrow(
    await Effect.runPromise(
      authConfig.parse(
        ConfigProvider.fromUnknown({
          ...previewHostBinding,
          [names.clientId]: "test-id",
          [names.clientSecret]: "test-secret",
          [names.secret]: "test-auth-secret",
        }),
      ),
    ),
  );
  const allowed = (location: string) => redirectAllowed(location, "https://stargrep.com", config.previewHost);
  expect(allowed("https://pr-1.stargrep.com/auth/callback/github/oauth-proxy")).toBe(true);
  for (const location of [
    "https://www.stargrep.com/",
    "https://pr-1-debug.stargrep.com/",
    "https://pr-1.attacker.example/",
    "https://pr-1.stargrep.com.attacker.example/",
    "http://pr-1.stargrep.com/",
    "https://pr-1.stargrep.com:8443/",
  ])
    expect(allowed(location)).toBe(false);
});
