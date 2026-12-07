import { isRepoAddress } from "../../lib/repo-page.ts";
import type { RepoPage } from "../../lib/rpc.ts";
import type { TopicRepoLine } from "./topic.ts";

// What a repo page's card shows: the repo, how many synced developers star it, how many alternatives passed, and the
// three it ranks first with how many developers star each.
export interface RepoCardData {
  readonly owner: string;
  readonly name: string;
  readonly devs: number;
  readonly alternatives: number;
  readonly top: ReadonlyArray<TopicRepoLine>;
}

export interface RepoCardSource {
  readonly repoPage: (owner: string, name: string) => Promise<RepoPage>;
}

export const readRepoCard = async (
  { repoPage }: RepoCardSource,
  owner: string,
  name: string,
): Promise<RepoCardData> => {
  if (!isRepoAddress(owner, name)) throw new Error("REPO_NOT_FOUND");
  const { repo, devs, alternatives, index } = await repoPage(owner, name);
  return {
    owner: repo.owner,
    name: repo.name,
    devs,
    alternatives: Math.max(index.alternatives, alternatives.length),
    top: alternatives.slice(0, 3).map((alternative) => ({
      owner: alternative.owner,
      name: alternative.name,
      devs: alternative.devs,
    })),
  };
};
