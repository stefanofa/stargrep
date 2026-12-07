import { RepoPanel } from "@stargrep/ui";
import { useState } from "react";
import { useRepoParam } from "../lib/panel-history.ts";
import { plainDetail } from "../lib/plain-detail.ts";
import type { ListedRepo, OpenListed } from "./repo-list.tsx";
import { repoPageLink } from "./repo-page-link.tsx";
import { TopicChips } from "./topic-chips.tsx";

// Opens the repo panel from a list's row through ?repo=, and remembers the row, so closing the panel focuses it again.
export function useOpenListed() {
  const panel = useRepoParam();
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const onOpen: OpenListed = (repo, link) => {
    setOpener(link);
    void panel.open(repo);
  };
  return { opener, onOpen, close: panel.close };
}

// The repo panel over a list of repos, showing the listed repo ?repo= names. It keeps the last repo it showed while it
// slides closed.
export function ListedPanel({
  listed,
  repo,
  opener,
  onClose,
}: {
  listed: ReadonlyArray<ListedRepo>;
  repo: string | undefined;
  opener: HTMLElement | null;
  onClose: () => void;
}) {
  const [panelRepo, setPanelRepo] = useState(repo);
  if (repo !== undefined && repo !== panelRepo) setPanelRepo(repo);
  const opened = listed.find((each) => `${each.owner}/${each.name}` === panelRepo);
  // @effect-diagnostics-next-line globalDate:off - list pages load no Effect, so the panel reads the platform's clock.
  const [at] = useState(() => Date.now());
  return (
    <RepoPanel
      repo={opened && plainDetail(opened, "devs" in opened ? opened.stars : null, at)}
      open={repo !== undefined && opened !== undefined}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      returnFocus={opener}
      topics={<TopicChips topics={opened?.topics ?? []} />}
      page={repoPageLink(opened)}
    />
  );
}
