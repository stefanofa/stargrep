export const stackName = "Stargrep";
export const webResourceId = "Web";

export const databases = {
  // The server in infra/host, at the private address its tunnel dials. infra/host.run.ts makes Cloudflare's side of it.
  production: {
    address: "10.77.0.1",
    port: 5432,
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
    // A preview answers with deterministic fakes unless its deploy opts in, so opening one spends no model money. A
    // local stage shares one database with its earlier runs, so it keeps the gateway unless its deploy asks for fakes.
    defaultAiProvider: isPreviewStage(stage) ? ("fake" as const) : ("gateway" as const),
  } as const;
};
export type StageSettings = ReturnType<typeof stageSettings>;
