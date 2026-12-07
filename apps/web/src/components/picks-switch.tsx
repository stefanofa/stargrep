import { cn, SwitchMark } from "@stargrep/ui";
import { useId } from "react";
import { destination, type Placement, type SwitchState, usePicksSwitch } from "../lib/monthly-picks.ts";
import type { MonthlyPicks } from "../lib/rpc.ts";

const lineOf = (state: SwitchState, what: string) => {
  if (state.kind === "unreadable") return "couldn't load this. try again in a bit.";
  if (state.kind === "ready" && state.save === "refused") return "couldn't save that. try again.";
  return `${what}. ${destination(state.kind === "ready" ? state.picks.to : undefined)}`;
};

// The monthly picks setting as one switch: the whole row turns it, and its line says what it is and where it goes.
export function PicksSwitch({
  placement,
  initial,
  label,
  what,
  className,
  textClassName,
}: {
  placement: Placement;
  initial: MonthlyPicks | null;
  label: string;
  // What the email holds, as the line under the label starts.
  what: string;
  className?: string;
  textClassName?: string;
}) {
  const { state, turn } = usePicksSwitch(placement, initial);
  const id = useId();
  const on = state.kind === "ready" && state.picks.optedIn;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-labelledby={`${id}-label`}
      aria-describedby={`${id}-line`}
      disabled={state.kind !== "ready"}
      onClick={() => turn(!on)}
      className={cn("flex items-center gap-3 text-left disabled:cursor-default", className)}
    >
      <SwitchMark checked={on} />
      <span className={cn("flex min-w-0 flex-col", textClassName)}>
        <span id={`${id}-label`}>{label}</span>
        <span
          id={`${id}-line`}
          className={cn(
            "font-sans text-sm font-normal text-balance",
            state.kind === "unreadable" || (state.kind === "ready" && state.save === "refused")
              ? "text-destructive"
              : "text-muted-foreground",
          )}
        >
          {lineOf(state, what)}
        </span>
      </span>
    </button>
  );
}
