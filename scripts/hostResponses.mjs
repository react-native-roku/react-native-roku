/** Read-only HTTP replies served in memory by the recording host. */
export function hostResponses(fixture) {
  if (!fixture) return undefined;
  const routes = new Map();
  for (const source of Array.isArray(fixture) ? fixture : [fixture]) {
    const origin = new URL(source.origin);
    if (!["https:", "http:"].includes(origin.protocol) || origin.origin !== source.origin)
      throw Error("Host response fixtures require a bare HTTP origin");
    const delayMs = source.delayMs ?? 0;
    if (!Number.isInteger(delayMs) || delayMs < 0 || delayMs > 2_147_483_647)
      throw Error("Host response delayMs must fit a nonnegative timer");
    for (const [path, json] of Object.entries(source.routes ?? {})) {
      const target = new URL(path, origin);
      if (target.origin !== origin.origin || path !== target.pathname)
        throw Error("Host response paths must be absolute paths on the fixture origin");
      if (routes.has(target.href)) throw Error("Duplicate host response: " + target.href);
      routes.set(target.href, { body: JSON.stringify(json), delayMs });
    }
  }
  return async ({ url, method, signal }) => {
    if (signal?.aborted) throw signal.reason;
    const target = new URL(url);
    const route = routes.get(target.origin + target.pathname);
    if (method !== "GET" || !route) throw new TypeError("No recorded response for this request");
    if (route.delayMs)
      await new Promise((resolve, reject) => {
        const abort = () => {
          clearTimeout(timer);
          reject(signal.reason);
        };
        const timer = setTimeout(() => {
          signal?.removeEventListener("abort", abort);
          resolve();
        }, route.delayMs);
        signal?.addEventListener("abort", abort, { once: true });
      });
    return {
      status: 200,
      url,
      headers: { "content-type": "application/json" },
      body: route.body,
    };
  };
}
