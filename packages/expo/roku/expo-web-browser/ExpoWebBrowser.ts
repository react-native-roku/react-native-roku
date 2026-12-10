/**
 * Roku implementation of the `ExpoWebBrowser` native module.
 *
 * A Roku has no web browser, so nothing here opens one. The answers are the ones the module
 * gives when a person closes the browser at once, and a refusal where answering would
 * be wrong:
 *
 *   openBrowserAsync        resolves { type: "cancel" } and says so once
 *   openAuthSessionAsync    rejects: signing in needs a browser, and no answer here could be
 *                           the person's. Use a device code flow (show a code and an address
 *                           for a phone).
 *   dismissBrowser          resolves { type: "dismiss" }: there is no browser open
 *   dismissAuthSession      does nothing
 *   warmUpAsync, coolDownAsync, mayInitWithUrlAsync, getCustomTabsSupportingBrowsersAsync
 *                           Android Custom Tabs helpers; they resolve with nothing in them,
 *                           so the library does not throw ERR_UNAVAILABLE for a missing member
 *
 * `maybeCompleteAuthSession` and `cancelPendingBrowserOpen` are not defined on iOS
 * either, and the library handles their absence itself.
 */
import { CodedError } from "../shared/errors.ts";
import { warnOnce } from "../shared/warn.ts";

export default function createExpoWebBrowser() {
  return {
    openBrowserAsync: async (_url: string, _options?: unknown): Promise<{ type: string }> => {
      warnOnce(
        "web-browser-open",
        "A Roku has no web browser, so openBrowserAsync opens nothing and resolves as cancelled. Show the address (or a QR code) for a phone instead.",
      );
      return { type: "cancel" };
    },
    dismissBrowser: async (): Promise<{ type: string }> => ({ type: "dismiss" }),
    openAuthSessionAsync: async (
      _url: string,
      _redirectUrl?: string | null,
      _options?: unknown,
    ): Promise<never> => {
      throw new CodedError(
        "ERR_WEB_BROWSER_UNAVAILABLE",
        "A Roku has no web browser, so an authentication session in a browser is not possible. Show a code and an address for a phone and sign in with a device code flow.",
      );
    },
    dismissAuthSession: (): void => {},
    warmUpAsync: async (_browserPackage?: string): Promise<Record<string, never>> => ({}),
    coolDownAsync: async (_browserPackage?: string): Promise<Record<string, never>> => ({}),
    mayInitWithUrlAsync: async (
      _url: string,
      _browserPackage?: string,
    ): Promise<Record<string, never>> => ({}),
    getCustomTabsSupportingBrowsersAsync: async () => ({
      browserPackages: [] as string[],
      servicePackages: [] as string[],
    }),
  };
}
