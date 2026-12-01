/** Read-only HTTP replies served in memory by the recording host. */
export function hostResponses(fixture) {
  if (!fixture) return undefined;
  const origin = new URL(fixture.origin);
  if (!["https:", "http:"].includes(origin.protocol) || origin.origin !== fixture.origin)
    throw Error("Host response fixtures require a bare HTTP origin");
  const routes = new Map();
  for (const [path, json] of Object.entries(fixture.routes ?? {})) {
    const url = new URL(path, origin);
    if (url.origin !== origin.origin || path !== url.pathname)
      throw Error("Host response paths must be absolute paths on the fixture origin");
    routes.set(path, JSON.stringify(json));
  }
  return async ({ url, method, signal }) => {
    if (signal?.aborted) throw signal.reason;
    const target = new URL(url);
    if (method !== "GET" || target.origin !== origin.origin || !routes.has(target.pathname))
      throw new TypeError("No recorded response for this request");
    return {
      status: 200,
      url,
      headers: { "content-type": "application/json" },
      body: routes.get(target.pathname),
    };
  };
}
