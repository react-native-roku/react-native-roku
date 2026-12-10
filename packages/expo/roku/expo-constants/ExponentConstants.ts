/**
 * Roku implementation of the `ExponentConstants` native module.
 *
 * expo-constants spreads every member of this module onto `Constants`, except `name`
 * and `appOwnership`, and reads `manifest` to build `expoConfig`. On iOS and Android
 * the module is made of the keys of ios/EXConstantsObjC/EXConstantsService.m and
 * android/.../ConstantsService.kt, plus one function; this is the same set for a
 * TV:
 *
 *   sessionId, executionEnvironment, statusBarHeight, deviceName, systemFonts,
 *   debugMode, isHeadless, manifest, platform, getWebViewUserAgentAsync
 *
 * `manifest` is the app's evaluated Expo config (app.json or app.config.js),
 * which react-native-roku reads at build time and hands over as
 * `platform.appManifest`. Without one, `Constants.expoConfig` is null and the
 * library says so itself, as it does on a bare iOS or Android app without its
 * embedded config.
 */

/** The part of react-native-roku's platform object this module uses. */
type RokuPlatform = { appManifest: Record<string, unknown> | null };

// Defined by the build: true in a development build.
declare const __DEV__: boolean | undefined;

function sessionId(): string {
  // Not security relevant: tells this launch of the app from another.
  const bytes = Array.from({ length: 16 }, () => Math.floor(Math.random() * 256));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const text = bytes.map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${text.slice(0, 8)}-${text.slice(8, 12)}-${text.slice(12, 16)}-${text.slice(16, 20)}-${text.slice(20)}`;
}

export default function createExponentConstants(platform: RokuPlatform) {
  return {
    sessionId: sessionId(),
    // A Roku channel is a plain app build: no Expo Go, no dev client, no store client.
    executionEnvironment: "bare",
    statusBarHeight: 0,
    deviceName: "Roku",
    // Roku draws text with the fonts the channel packaged; the system fonts are not listed.
    systemFonts: [] as string[],
    debugMode: typeof __DEV__ !== "undefined" && __DEV__ === true,
    isHeadless: false,
    manifest: platform.appManifest,
    platform: { roku: {} },
    // tvOS answers null: there is no web view to ask.
    getWebViewUserAgentAsync: async (): Promise<string | null> => null,
  };
}
