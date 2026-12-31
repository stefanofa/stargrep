// Renders requests the way the Worker renders a page: the real route tree, the server branch of the page loaders,
// the in-process API client and TanStack's SSR handler, with fake services behind the API. A test runs this in its own
// process with SSR set, so the server's module state never leaks into the hydrating browser, and sends it one request at
// a time. A request's env holds for its render alone. With
// STARGREP_API_FAILURE set, the API's config call fails with that message, so the session loader fails, and with
// STARGREP_LIST_FAILURE set, its people call does, which the people page shows without failing. With
// STARGREP_PAGE_FAILURE set, the page loader fails with that message after the session loaded. With
// STARGREP_CACHED_SEARCH set to JSON such as {"q":"phone automation","minutesAgo":6}, the API's answer cache holds the
// demo's planned answer for q, stored that long before the render. STARGREP_HEADER_STARS sets the header's GitHub star
// count, which is none without it. With STARGREP_HELD_STARS set, the API never answers the server's reads of a library.
import { mock } from "bun:test";
import * as Effect from "effect/Effect";

export interface RenderRequest {
  readonly path: string;
  readonly cookie?: string | undefined;
  readonly env: Readonly<Record<string, string>>;
}

const render = async ({ path, cookie }: RenderRequest) => {
  const request = new Request(`http://localhost${path}`, cookie === undefined ? {} : { headers: { cookie } });
  const { disabled } = await import("@stargrep/api/answer-cache");
  const { serveApi, requested, searched, cacheHolding } = await import("./page-api.ts");
  // Bun loads a CSS import as an object, where Vite gives the root route a URL string.
  mock.module("../src/styles.css?url", () => ({ default: "/styles.css" }));
  // The Worker's app module binds Cloudflare's env. The page path needs its API handler, and a cache that keeps nothing
  // unless the test filled it before the render.
  const failure = process.env.STARGREP_API_FAILURE;
  const listFailure = process.env.STARGREP_LIST_FAILURE;
  const starsHeld = process.env.STARGREP_HELD_STARS !== undefined;
  const answer = (incoming: Request) => {
    const { pathname } = new URL(incoming.url);
    if (failure !== undefined && pathname === "/rpc/config") return Promise.reject(new Error(failure));
    if (listFailure !== undefined && pathname === "/rpc/people") return Promise.reject(new Error(listFailure));
    if (starsHeld && pathname === "/rpc/stars") return new Promise<never>(() => {});
    return serveApi(incoming);
  };
  const filled = process.env.STARGREP_CACHED_SEARCH;
  const { q, minutesAgo } = filled === undefined ? { q: undefined, minutesAgo: 0 } : JSON.parse(filled);
  const answerCache = q === undefined ? disabled : await cacheHolding(q, minutesAgo);
  const starsSet = process.env.STARGREP_HEADER_STARS;
  const headerStars = starsSet === undefined || starsSet === "" ? null : Number(starsSet);
  mock.module("../src/server/app.ts", () => ({
    serveApi: answer,
    answers: () => answerCache,
    waitUntil: () => {},
    headerStars: async () => headerStars,
    reportFailure: (message: string, fields: Readonly<Record<string, unknown>>) =>
      Effect.runPromise(Effect.logError(message, fields)),
  }));
  // TanStack Start hands the request to server code through its own context, which this script stands in for.
  const pageFailure = process.env.STARGREP_PAGE_FAILURE;
  let reads = 0;
  const headers: Record<string, string> = {};
  let status: number | undefined;
  mock.module("@tanstack/react-start/server", () => ({
    getRequest: () => {
      reads += 1;
      if (pageFailure !== undefined && reads > 1) throw new Error(pageFailure);
      return request;
    },
    setResponseHeader: (name: string, value: string) => {
      headers[name] = value;
    },
    setResponseStatus: (code: number) => {
      status = code;
    },
  }));

  const { routeTree } = await import("../src/routeTree.gen.ts");
  const { createRouter } = await import("@tanstack/react-router");
  const { createRequestHandler, RouterServer, renderRouterToString } = await import(
    "@tanstack/react-router/ssr/server"
  );

  const handler = createRequestHandler({ request, createRouter: () => createRouter({ routeTree, isServer: true }) });
  const { withEdgeCache } = await import("../src/server/edge-cache.ts");
  const response = withEdgeCache(
    request,
    await handler(({ router, responseHeaders }) =>
      renderRouterToString({ router, responseHeaders, children: <RouterServer router={router} /> }),
    ),
  );
  return {
    status: status ?? response.status,
    location: response.headers.get("location"),
    html: await response.text(),
    requested,
    searched,
    headers,
    cacheControl: response.headers.get("cache-control"),
    edge: [response.headers.get("cloudflare-cdn-cache-control"), response.headers.get("vary")],
  };
};

// The libraries load once for every render. This repo's own modules load afresh for each, so no module state, such as an
// engine an earlier page loaded, hides what a new isolate's first page would do.
const forgetOwnModules = () => {
  for (const file of Object.keys(require.cache)) {
    if (file !== import.meta.path && !file.includes("/node_modules/")) delete require.cache[file];
  }
};

process.on("message", async (request: RenderRequest) => {
  forgetOwnModules();
  Object.assign(process.env, request.env);
  try {
    process.send?.({ rendered: await render(request) });
  } catch (error) {
    process.send?.({ failed: Bun.inspect(error) });
  } finally {
    for (const name of Object.keys(request.env)) delete process.env[name];
  }
});
