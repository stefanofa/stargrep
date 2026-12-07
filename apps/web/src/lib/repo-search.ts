// An address's ?repo=, the repo whose panel is open over a list, as owner/name.
export const repoSearch = (search: Record<string, unknown>): { repo?: string } =>
  typeof search.repo === "string" && search.repo !== "" ? { repo: search.repo.slice(0, 200) } : {};
