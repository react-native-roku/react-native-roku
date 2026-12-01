import { warnOnce } from "../host/degrade";
/** Native crash capture cannot be started from the JS-only Sentry SDK on Roku. */
export function nativeCrash() {
  warnOnce(
    "sentry.nativeCrash",
    "RNR_SENTRY_NATIVE_CRASH",
    "Sentry native crash capture is unavailable on Roku. JavaScript events continue through the SDK transport.",
  );
}
