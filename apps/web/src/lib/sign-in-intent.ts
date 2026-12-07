import { signIn } from "./auth-client.ts";

// Something a signed-out visitor asked for, such as a follow, waits in this tab's sessionStorage under a random
// single-use nonce, and the sign-in comes back with only the nonce in the address. A link can name a nonce but not plant
// the intent, so an address alone never acts for anyone. parse checks what storage holds, since anything can write it.
export const signInIntent = <A extends object>(
  name: string,
  parse: (saved: Record<string, unknown>) => A | undefined,
) => {
  const key = `stargrep-${name}-intent`;
  const param = `${name}-intent`;
  return {
    param,
    signIn: (intent: A) => {
      // @effect-diagnostics-next-line cryptoRandomUUID:off - the browser's own random ID, for a nonce no server sees.
      const nonce = crypto.randomUUID();
      try {
        sessionStorage.setItem(key, JSON.stringify({ ...intent, nonce }));
      } catch {}
      const url = new URL(location.href);
      url.searchParams.set(param, nonce);
      return signIn(`${url.pathname}${url.search}`);
    },
    // The intent a sign-in came back with, when the address names the nonce this tab saved it under. It drops the nonce
    // from the address and the intent from storage either way, so an intent applies at most once.
    take: (): A | undefined => {
      const url = new URL(location.href);
      const nonce = url.searchParams.get(param);
      if (nonce === null) return undefined;
      url.searchParams.delete(param);
      history.replaceState(history.state, "", `${url.pathname}${url.search}${url.hash}`);
      try {
        const raw = sessionStorage.getItem(key);
        sessionStorage.removeItem(key);
        if (raw === null) return undefined;
        const saved: unknown = JSON.parse(raw);
        if (typeof saved !== "object" || saved === null || !("nonce" in saved) || saved.nonce !== nonce)
          return undefined;
        return parse(saved as Record<string, unknown>);
      } catch {
        return undefined;
      }
    },
  };
};
