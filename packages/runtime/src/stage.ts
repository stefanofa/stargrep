export const stackName = "Stargrep";
export const webResourceId = "Web";

export const databases = {
  // On the server in infra/host. infra/host.run.ts makes Cloudflare's side of the way there.
  production: {
    name: "stargrep",
    user: "stargrep",
  },
  previews: {
    logicalId: "ProjectPreviewsUsEast",
    name: "stargrep-previews-us-east",
    region: "aws-us-east-1",
    pgVersion: 17,
    historyRetentionSeconds: 0,
    expiryDays: 14,
    maxCompute: 1,
  },
} as const;

export const isPreviewStage = (stage: string) => /^pr-\d+$/.test(stage);

export const stageSettings = (stage: string) => {
  const production = stage === "prod";
  return {
    stage,
    production,
    defaultServerToken: production ? ("app" as const) : ("pat" as const),
    database: production ? databases.production : databases.previews,
    // Next to the stage's database: the server in Los Angeles, or the previews' Neon project.
    placement: { region: production ? ("gcp:us-west2" as const) : ("aws:us-east-1" as const) },
    retain: production,
    debug: !production,
    // A cron's query wakes a preview's sleeping Neon compute, and the sweeps run every ten minutes, so a pull request
    // left open would keep its database running for as long as it stays open.
    crons: !isPreviewStage(stage),
    // A preview answers with deterministic fakes unless its deploy opts in, so opening one spends no model money. A
    // local stage shares one database with its earlier runs, so it keeps the gateway unless its deploy asks for fakes.
    defaultAiProvider: isPreviewStage(stage) ? ("fake" as const) : ("gateway" as const),
  } as const;
};
export type StageSettings = ReturnType<typeof stageSettings>;
