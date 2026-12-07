import { Tile } from "@stargrep/ui";
import { Link } from "@tanstack/react-router";
import { signOut } from "../lib/auth-client.ts";
import type { MonthlyPicks } from "../lib/rpc.ts";
import { PicksSwitch } from "./picks-switch.tsx";

const item =
  "flex items-center justify-between gap-3 font-sans text-base font-medium max-sm:border-t-[1.5px] max-sm:border-muted max-sm:py-3 max-sm:text-foreground";
const link = `${item} sm:rounded-sm sm:text-accent-strong sm:underline-offset-4 sm:hover:underline`;
const arrow = (
  <span aria-hidden className="text-muted-foreground sm:hidden">
    →
  </span>
);

// The end of your own page, where the account lives: whom you follow, the GitHub import, signing out, and below them on
// a desktop the monthly picks switch. A phone gets a short list, sign out last.
export function AccountRow({ picks }: { picks: MonthlyPicks | null }) {
  return (
    <Tile
      variant="quiet"
      className="flex flex-wrap items-center gap-x-7 gap-y-4 px-tile py-[18px] max-sm:flex-col max-sm:flex-nowrap max-sm:items-stretch max-sm:gap-0 max-sm:px-gap max-sm:py-1.5"
    >
      <h2 className="font-sans text-label font-semibold text-muted-foreground uppercase max-sm:pt-3 max-sm:pb-1.5">
        only you see this
      </h2>
      <Link to="/following/people" className={link}>
        <span>
          people you follow<span className="max-sm:hidden"> →</span>
        </span>
        {arrow}
      </Link>
      <Link to="/following/people" search={{ pick: true }} className={link}>
        import follows from GitHub
        {arrow}
      </Link>
      <PicksSwitch
        placement="account"
        initial={picks}
        label="monthly picks"
        what="a monthly email of what developers starred"
        className={`${item} max-sm:flex-row-reverse sm:order-last sm:basis-full sm:justify-start sm:border-t-[1.5px] sm:border-muted sm:pt-4`}
        textClassName="sm:flex-row sm:items-baseline sm:gap-3"
      />
      <button
        type="button"
        onClick={() => {
          signOut().catch(() => {});
        }}
        className={`${item} sm:ml-auto sm:h-9 sm:rounded-full sm:bg-card sm:px-4 sm:text-meta sm:font-semibold sm:transition-colors sm:duration-120 sm:hover:bg-muted`}
      >
        sign out
      </button>
    </Tile>
  );
}
