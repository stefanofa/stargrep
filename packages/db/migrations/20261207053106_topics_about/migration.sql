-- GitHub's short description of each topic GitHub Explore curates, which the nightly topics refresh copies from the
-- accepted subjects. The column reads null until the next refresh, or until `bun run --cwd packages/db refresh-topics`
-- runs after the deploy.
ALTER TABLE "topics" ADD COLUMN "about" text;
