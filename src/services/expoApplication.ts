import { degraded } from "../host/degrade";
import { nativeDeviceDescription } from "../react-native/environment";
import { RokuHostError } from "../scene/sceneGraph.types";

/**
 * `expo-application` on Roku: the channel's title, ID (`dev` when sideloaded)
 * and manifest version, read when the module first loads.
 */
export enum ApplicationReleaseType {
  UNKNOWN = 0,
  SIMULATOR = 1,
  ENTERPRISE = 2,
  DEVELOPMENT = 3,
  AD_HOC = 4,
  APP_STORE = 5,
}
const device = nativeDeviceDescription();
const version = device.appVersion?.split(".") ?? [];
export const applicationName: string | null = device.appTitle ?? null;
export const applicationId: string | null = device.appId ?? null;
/** The channel's `major.minor.build`. */
export const nativeApplicationVersion: string | null = device.appVersion ?? null;
/** The manifest's `build_version`. */
export const nativeBuildVersion: string | null = version[2] ?? null;

const unavailable = (name: string) =>
  Promise.reject(new RokuHostError("C03_EXPO_APPLICATION", `${name} is not available on Roku`));
/** An empty string, as expo-application answers outside Android, with one development warning. */
export function getAndroidId(): string {
  degraded(
    "C03_EXPO_APPLICATION",
    "getAndroidId is Android-only; it returns an empty string on Roku.",
    "C03_EXPO_APPLICATION:getAndroidId",
  );
  return "";
}
export const getIosIdForVendorAsync = (): Promise<string | null> => Promise.resolve(null);
/** The install referrer is a Google Play fact; with no store, the referrer is empty. */
export const getInstallReferrerAsync = (): Promise<string> => {
  degraded(
    "C03_EXPO_APPLICATION",
    "getInstallReferrerAsync is Android-only; it resolves an empty string on Roku.",
    "C03_EXPO_APPLICATION:getInstallReferrerAsync",
  );
  return Promise.resolve("");
};
export const getInstallationTimeAsync = (): Promise<Date> =>
  unavailable("getInstallationTimeAsync");
export const getLastUpdateTimeAsync = (): Promise<Date> => unavailable("getLastUpdateTimeAsync");
export const getApplicationReleaseTypeAsync = (): Promise<ApplicationReleaseType> =>
  Promise.resolve(
    device.appId === "dev" ? ApplicationReleaseType.DEVELOPMENT : ApplicationReleaseType.UNKNOWN,
  );

export * from "../compatibility/expoApplication";
