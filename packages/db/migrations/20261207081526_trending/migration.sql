-- What synced developers starred most this week and this month, for the trending page. The nightly refresh writes
-- both rows. Until it runs, or until `bun run --cwd packages/db refresh-topics` runs after the deploy, the page says
-- nothing is trending yet.
CREATE TYPE "trending_period" AS ENUM('week', 'month');--> statement-breakpoint
CREATE TABLE "trending" (
	"period" "trending_period" PRIMARY KEY,
	"since" timestamp with time zone NOT NULL,
	"until" timestamp with time zone NOT NULL,
	"repos" jsonb DEFAULT '[]' NOT NULL,
	"topics" jsonb DEFAULT '[]' NOT NULL
);
