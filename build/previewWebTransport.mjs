/** The browser belongs to the preview host. The application uses Roku's fetch contract. */
export function createPreviewWebTransport() {
  const transport = async ({ url, method, headers, body, redirect, signal }) => {
    const browserAbort = new AbortController();
    const abort = () => browserAbort.abort(signal.reason);
    signal?.addEventListener("abort", abort, { once: true });
    try {
      if (signal?.aborted) abort();
      const response = await fetch(url, {
        method,
        headers,
        body,
        redirect,
        signal: browserAbort.signal,
        credentials: "omit",
      });
      return {
        status: response.status,
        headers: Object.fromEntries(response.headers),
        body: await response.text(),
        url: response.url,
        redirected: response.redirected,
      };
    } finally {
      signal?.removeEventListener("abort", abort);
    }
  };
  return transport;
}
