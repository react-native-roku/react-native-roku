import { RokuHostError } from "../scene/sceneGraph.types";

/**
 * `expo-web-browser` on Roku. A Roku has no web browser, so opening a page or an
 * auth session rejects with what to do instead; importing the module and the
 * calls that only prepare a browser succeed, so the rest of the app runs.
 */
export const WebBrowserResultType = Object.freeze({
  CANCEL: "cancel",
  DISMISS: "dismiss",
  OPENED: "opened",
  LOCKED: "locked",
} as const);
export type WebBrowserResultType = (typeof WebBrowserResultType)[keyof typeof WebBrowserResultType];
export const WebBrowserPresentationStyle = Object.freeze({
  FULL_SCREEN: "fullScreen",
  PAGE_SHEET: "pageSheet",
  FORM_SHEET: "formSheet",
  CURRENT_CONTEXT: "currentContext",
  OVER_FULL_SCREEN: "overFullScreen",
  OVER_CURRENT_CONTEXT: "overCurrentContext",
  POPOVER: "popover",
  AUTOMATIC: "automatic",
} as const);
export type WebBrowserResult = { readonly type: WebBrowserResultType };
export type WebBrowserOpenOptions = Readonly<Record<string, unknown>>;
export type AuthSessionOpenOptions = WebBrowserOpenOptions;
export type WebBrowserAuthSessionResult =
  WebBrowserResult | { readonly type: "success"; readonly url: string };
export type WebBrowserCompleteAuthSessionResult = {
  readonly type: "success" | "failed";
  readonly message: string;
};

const noBrowser = (what: string) =>
  new RokuHostError(
    "C21_WEB_BROWSER",
    `A Roku has no web browser, so ${what} is not possible. Show the address (or a QR code) for a phone instead; to sign in, use a device code flow.`,
  );

/** Rejects: a Roku has no web browser. */
export async function openBrowserAsync(
  _url: string,
  _browserParams?: WebBrowserOpenOptions,
): Promise<WebBrowserResult> {
  throw noBrowser("opening a web page");
}

/** Rejects: a Roku has no web browser to sign in with. */
export async function openAuthSessionAsync(
  _url: string,
  _redirectUrl?: string | null,
  _options?: AuthSessionOpenOptions,
): Promise<WebBrowserAuthSessionResult> {
  throw noBrowser("an authentication session in a browser");
}

/** Resolves as dismissed: there is no browser open. */
export async function dismissBrowser(): Promise<{ type: "dismiss" }> {
  return { type: "dismiss" };
}

/** Accepted; there is no session to dismiss. */
export function dismissAuthSession(): void {}

/** As on Android and iOS: completing a web auth session is not supported here. */
export function maybeCompleteAuthSession(
  _options?: Readonly<Record<string, unknown>>,
): WebBrowserCompleteAuthSessionResult {
  return { type: "failed", message: "Not supported on this platform" };
}

/** No browsers: these Android Custom Tabs helpers resolve empty. */
export async function getCustomTabsSupportingBrowsersAsync(): Promise<{
  browserPackages: string[];
  defaultBrowserPackage?: string;
  servicePackages: string[];
  preferredBrowserPackage?: string;
}> {
  return { browserPackages: [], servicePackages: [] };
}
export async function warmUpAsync(_browserPackage?: string): Promise<{ servicePackage?: string }> {
  return {};
}
export async function mayInitWithUrlAsync(
  _url: string,
  _browserPackage?: string,
): Promise<{ servicePackage?: string }> {
  return {};
}
export async function coolDownAsync(
  _browserPackage?: string,
): Promise<{ servicePackage?: string }> {
  return {};
}
