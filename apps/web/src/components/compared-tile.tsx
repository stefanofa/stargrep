import { formatStars, Tile } from "@stargrep/ui";
import { Link } from "@tanstack/react-router";
import type { RepoPage } from "../lib/rpc.ts";
import { formatCount } from "../lib/whose.ts";

const number = "text-right font-display text-[20px] leading-6 font-semibold tabular-nums";
const heading = "pb-2 text-right font-sans text-sm font-medium text-secondary-foreground";

// The page's one butter tile: the repo beside the alternatives that list it back among their closest, as numbers in
// fixed lanes, so the two read both ways. It holds no verdict on which to use.
export function ComparedTile({ page }: { page: RepoPage }) {
  const { repo, devs, stars, comparedWith } = page;
  const rows = [
    { key: "self", name: repo.name, link: null, devs, both: null, stars },
    ...comparedWith.map((each) => ({
      key: String(each.id),
      name: each.name,
      link: { owner: each.owner, repo: each.name },
      devs: each.devs,
      both: each.reasons.sharedDevs,
      stars: each.stars,
    })),
  ];
  return (
    <Tile variant="highlight" className="flex flex-col gap-4 px-gap pt-[22px] pb-gap sm:px-[30px] sm:pt-tile sm:pb-6">
      <h2 className="font-display text-[24px] leading-7 font-semibold tracking-snug sm:text-[26px] sm:leading-[30px]">
        compared with
      </h2>
      <table className="w-full table-fixed border-collapse">
        <colgroup>
          <col />
          <col className="w-[72px]" />
          <col className="w-[84px]" />
          <col className="w-[72px]" />
        </colgroup>
        <thead>
          <tr className="border-b-[1.5px] border-ink/14">
            <th className="pb-2">
              <span className="sr-only">repo</span>
            </th>
            <th className={heading}>people</th>
            <th className={heading}>star both</th>
            <th className={heading}>★ GitHub</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={row.key} className={index === 0 ? "[&>*]:pt-4" : "[&>*]:pt-3"}>
              <th scope="row" className="truncate text-left font-display text-[20px] leading-6 font-semibold">
                {row.link === null ? (
                  row.name
                ) : (
                  <Link
                    to="/$owner/$repo"
                    params={row.link}
                    className="rounded-sm text-accent-strong underline-offset-4 hover:underline"
                  >
                    {row.name}
                  </Link>
                )}
              </th>
              <td className={number}>{formatCount(row.devs)}</td>
              <td className={number}>
                {row.both === null ? <span className="text-ink/35">–</span> : formatCount(row.both)}
              </td>
              <td className={number}>{row.stars === null ? "" : formatStars(row.stars)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="border-t-[1.5px] border-ink/14 pt-3.5 font-sans text-meta leading-5 text-secondary-foreground">
        {`${comparedWith.length === 1 ? "This one also lists" : "Each of these also lists"} ${repo.name} among its own closest alternatives.`}
      </p>
    </Tile>
  );
}
