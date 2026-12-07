import { useEffect, useState } from "react";
import { api, type Client, type MonthlyPicks } from "./rpc.ts";

export type Placement = Parameters<Client["setMonthlyPicks"]>[0]["placement"];

// A monthly picks switch as the page shows it. It moves at once when turned, and moves back when the save fails.
export type SwitchState =
  | { readonly kind: "reading" }
  | { readonly kind: "unreadable" }
  | { readonly kind: "ready"; readonly picks: MonthlyPicks; readonly save: "idle" | "saving" | "refused" };

// A page that read the opt-in on the server starts from it. Without it the switch reads it once it mounts.
export const usePicksSwitch = (placement: Placement, initial: MonthlyPicks | null) => {
  const [state, setState] = useState<SwitchState>(
    initial === null ? { kind: "reading" } : { kind: "ready", picks: initial, save: "idle" },
  );
  const read = initial === null;
  useEffect(() => {
    if (!read) return;
    api()
      .monthlyPicks()
      .then(
        (picks) => setState({ kind: "ready", picks, save: "idle" }),
        () => setState({ kind: "unreadable" }),
      );
  }, [read]);

  const turn = (optedIn: boolean) => {
    if (state.kind !== "ready" || state.save === "saving") return;
    const before = state.picks;
    setState({ kind: "ready", picks: { ...before, optedIn }, save: "saving" });
    api()
      .setMonthlyPicks({ optedIn, placement })
      .then(
        (picks) => setState({ kind: "ready", picks, save: "idle" }),
        () => setState({ kind: "ready", picks: before, save: "refused" }),
      );
  };

  return { state, turn };
};

// Where monthly picks would go, shortened so a screenshot of your own page doesn't show the whole address.
const shortAddress = (address: string) => {
  const at = address.lastIndexOf("@");
  const dot = address.lastIndexOf(".");
  return at < 1 || dot < at ? address : `${address.slice(0, at)}@…${address.slice(dot + 1)}`;
};

// Where the email would go, or that GitHub gave no address it can reach, when that is known. Nothing sends monthly
// picks yet, and every line says so.
export const destination = (to: string | null | undefined) =>
  to === null
    ? "GitHub gave stargrep no address it can send to, and nothing is sent yet."
    : `${to === undefined ? "" : `it goes to ${shortAddress(to)}. `}nothing is sent yet.`;
