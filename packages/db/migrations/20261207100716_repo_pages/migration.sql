-- Repo pages. alternative_pool, alternative_lists, and alternatives start empty, and the alternatives refresh fills them
-- (`bun run --cwd packages/db refresh-alternatives` once, then the nightly cron). repo_renames starts empty and
-- records renames from here on.
CREATE TABLE "alternative_lists" (
	"repo_id" bigint PRIMARY KEY,
	"refreshed_at" timestamp with time zone NOT NULL,
	"passing" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "alternative_pool" (
	"repo_id" bigint PRIMARY KEY,
	"embedding" halfvec(1024) NOT NULL,
	"owner" text NOT NULL,
	"name" text NOT NULL,
	"kinds" "knowledge_kind"[] NOT NULL,
	"statuses" "knowledge_status"[] NOT NULL,
	"topics" text[] NOT NULL,
	"devs" integer NOT NULL,
	"stars" integer NOT NULL,
	"uses" bigint[] NOT NULL,
	"claims" bigint[] NOT NULL
);
--> statement-breakpoint
CREATE TABLE "alternatives" (
	"repo_id" bigint,
	"alternative_id" bigint,
	"place" smallint NOT NULL,
	"distance" double precision NOT NULL,
	"shared_devs" integer NOT NULL,
	"shared_kind" "knowledge_kind",
	"shared_topics" text[] NOT NULL,
	"claims" boolean NOT NULL,
	CONSTRAINT "alternatives_pkey" PRIMARY KEY("repo_id","alternative_id")
);
--> statement-breakpoint
CREATE TABLE "repo_renames" (
	"full_name" text PRIMARY KEY,
	"repo_id" bigint NOT NULL,
	"renamed_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
-- A page is asked for by owner and name in any case, and a page asked for by a repo's former name finds it in
-- repo_renames, which a trigger on repos writes. Both lock repos, so they come last, in one statement. A deploy runs
-- each migration in one transaction, so no index can be built concurrently here, and a build blocks writes to repos
-- while it scans them. So prod gets repos_name_idx built concurrently by hand before this deploys, and the statement
-- here does nothing there. A fresh database builds it here. The scan reads all of repos, 28 s on a branch of prod, so
-- this transaction allows 2 minutes. That limit takes effect at the next statement, so it is a statement of its own.
-- The lock timeout fails the migration rather than queue reads behind it, and a rerun retries it. A rename only in case
-- keeps the key, so it writes no row.
set local statement_timeout = '2min';
--> statement-breakpoint
do $repos$
begin
set local lock_timeout = '1s';
create index if not exists repos_name_idx on repos (lower(owner), lower(name));
create function repos_record_rename() returns trigger language plpgsql as $rename$
begin
  insert into repo_renames (full_name, repo_id, renamed_at)
  values (lower(old.owner || '/' || old.name), old.id, now())
  on conflict (full_name) do update set repo_id = excluded.repo_id, renamed_at = excluded.renamed_at;
  return null;
end
$rename$;
create trigger repos_renamed after update of owner, name on repos
  for each row when (lower(old.owner || '/' || old.name) is distinct from lower(new.owner || '/' || new.name))
  execute function repos_record_rename();
end
$repos$;
