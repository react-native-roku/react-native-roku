/** A launcher may supply an app URL directly or use a route as its Roku content ID. */
export function launchURL(params: Readonly<Record<string, unknown>>): string | undefined {
  for (const candidate of [params.url, params.contentId, params.contentID, params.contentid]) {
    if (typeof candidate === "string" && /^(?:[a-z][a-z0-9+.-]*:\/\/|\/(?!\/))/i.test(candidate))
      return candidate;
  }
  return undefined;
}
