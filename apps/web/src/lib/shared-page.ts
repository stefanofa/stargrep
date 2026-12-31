// What a page that is the same for every signed-out visitor tells Cloudflare: keep it an hour, and for a day after that
// answer with the kept copy while a fresh one renders. The header stops at Cloudflare, so a browser keeps nothing and a
// reload still asks. A loader adds it beside its head, only when what the page shows loaded, and server/edge-cache.ts
// takes it back from a signed-in viewer's page.
export const sharedPage = {
  "cloudflare-cdn-cache-control": "public, max-age=3600, stale-while-revalidate=86400, stale-if-error=86400",
};
