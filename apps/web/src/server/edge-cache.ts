const edgeControl = "cloudflare-cdn-cache-control";

export const hasSession = (request: Request) =>
  /(^|;\s*)(__Secure-)?better-auth\.session_token=/.test(request.headers.get("cookie") ?? "");

// Cloudflare looks for a kept answer before it runs this Worker, and it keeps any answer whose headers don't forbid it,
// for two hours when they say nothing. So every answer leaves here with a verdict of its own: one that asked to be
// shared, and answered a request without a session, is kept for that exact cookie header, which holds choices the
// server paints. Everything else is never kept.
export const withEdgeCache = (request: Request, response: Response) => {
  const shared = response.status === 200 && response.headers.has(edgeControl) && !hasSession(request);
  const answer = new Response(response.body, response);
  if (shared) answer.headers.append("vary", "cookie");
  else answer.headers.set(edgeControl, "no-store");
  return answer;
};
