/**
 * What expo-web-browser 58.1.0 gets from its native side on Roku.
 *
 * A Roku has no web browser. Opening a page resolves as if the person closed the browser
 * at once, an authentication session rejects, and the helpers that only prepare a browser
 * answer with nothing so the library does not throw.
 */
import { no, partial, works, count, type Table } from "../shared/coverage.ts";

export { count };

export const module: Table = {
  openBrowserAsync: no(
    "opens nothing: resolves { type: 'cancel' } and says once to show an address or a QR code for a phone",
  ),
  dismissBrowser: partial("resolves { type: 'dismiss' }: no browser is open"),
  openAuthSessionAsync: no(
    "rejects with ERR_WEB_BROWSER_UNAVAILABLE: signing in needs a browser; use a device code flow",
  ),
  dismissAuthSession: works,
  warmUpAsync: partial("resolves {}: an Android Custom Tabs helper"),
  coolDownAsync: partial("resolves {}: an Android Custom Tabs helper"),
  mayInitWithUrlAsync: partial("resolves {}: an Android Custom Tabs helper"),
  getCustomTabsSupportingBrowsersAsync: partial(
    "resolves empty lists: an Android Custom Tabs helper",
  ),
  getCustomTabsSupportingBrowsers: no(
    "the iOS module's name for the previous one; the library asks for the Async name",
  ),
  cancelPendingBrowserOpen: no("Android only; not defined, and the library calls it with ?. only"),
  maybeCompleteAuthSession: no(
    "not defined natively on iOS or Android; the library answers { type: 'failed' } itself",
  ),
};

export const modules: Table = {
  ExpoWebBrowser: works,
};
