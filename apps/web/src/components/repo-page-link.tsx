import { Link } from "@tanstack/react-router";

// The repo panel's link to a repo's own page, or none when the panel shows no repo.
export const repoPageLink = (repo: { readonly owner: string; readonly name: string } | undefined) =>
  repo === undefined ? undefined : <Link to="/$owner/$repo" params={{ owner: repo.owner, repo: repo.name }} />;
