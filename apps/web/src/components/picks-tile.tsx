import { buttonVariants, cn, Tile } from "@stargrep/ui";
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { api } from "../lib/rpc.ts";
import { signInIntent } from "../lib/sign-in-intent.ts";
import { textLinkClass } from "./external-text-link.tsx";
import { GitHubMark } from "./github-mark.tsx";

// A topic page's tile signs a visitor in and opts them in when they come back.
const picksIntent = signInIntent("picks", ({ optIn }) => (optIn === true ? { optIn } : undefined));

const signInForPicks = () => picksIntent.signIn({ optIn: true });

// What turning monthly picks on after sign-in came to: nothing to do, saved, or refused.
type Returned =
  | { readonly kind: "none" }
  | { readonly kind: "saving" }
  | { readonly kind: "saved" }
  | { readonly kind: "failed" };

const useOptInOnReturn = (signedIn: boolean) => {
  const [returned, setReturned] = useState<Returned>({ kind: "none" });
  const optIn = () => {
    setReturned({ kind: "saving" });
    api()
      .setMonthlyPicks({ optedIn: true, placement: "topic" })
      .then(
        () => setReturned({ kind: "saved" }),
        () => setReturned({ kind: "failed" }),
      );
  };
  useEffect(() => {
    if (signedIn && picksIntent.take() !== undefined) optIn();
  }, [signedIn]);
  return { returned, retry: optIn };
};

const heading = "font-display text-xl leading-7 font-semibold tracking-snug";
const body = "font-sans text-meta text-secondary-foreground";

// A topic page's invitation, under related: a visitor signs in with GitHub and comes back with monthly picks on. Once
// signed in it says how that went, and otherwise shows nothing, since the setting lives on your own page.
export function PicksTile({ signedIn }: { signedIn: boolean }) {
  const { returned, retry } = useOptInOnReturn(signedIn);
  const [leaving, setLeaving] = useState(false);
  if (signedIn && returned.kind === "none") return null;
  return (
    <Tile
      aria-busy={leaving || returned.kind === "saving"}
      className="flex min-w-0 flex-col items-start gap-3 px-5 pt-5 pb-5 sm:px-6 sm:pt-6 sm:pb-[22px]"
    >
      <h2 className={heading}>{returned.kind === "saved" ? "monthly picks is on" : "monthly picks"}</h2>
      {!signedIn && (
        <>
          <p className={body}>once a month, an email of the repos developers here starred most.</p>
          <button
            type="button"
            disabled={leaving}
            onClick={() => {
              setLeaving(true);
              signInForPicks().catch(() => setLeaving(false));
            }}
            className={cn(buttonVariants({ variant: "primary" }), "mt-1")}
          >
            <GitHubMark className="size-4" />
            sign in with GitHub to get it
          </button>
          <p className="font-sans text-sm text-muted-foreground">
            nothing is sent yet. turn it off anytime on your page.
          </p>
        </>
      )}
      {returned.kind === "saving" && <p className={body}>turning it on…</p>}
      {returned.kind === "saved" && (
        <>
          <p className={body}>nothing is sent yet. your page says where it goes.</p>
          <Link
            to="/{-$login}"
            params={{ login: undefined }}
            className={cn(textLinkClass, "font-sans text-meta font-medium")}
          >
            turn it off on your page →
          </Link>
        </>
      )}
      {returned.kind === "failed" && (
        <>
          <p role="status" className="font-sans text-meta text-destructive">
            couldn't turn it on. try again in a moment.
          </p>
          <button type="button" onClick={retry} className={buttonVariants({ variant: "primary" })}>
            try again
          </button>
        </>
      )}
    </Tile>
  );
}
