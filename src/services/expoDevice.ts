import { nativeDeviceDescription, nativeEmulatorStatus } from "../react-native/environment";
import { RokuHostError } from "../scene/sceneGraph.types";

/**
 * `expo-device` on Roku. The constants are read when the module first loads,
 * which in a Roku app is after the native root exists; facts a TV does not
 * have are `null`, as in expo-device where a platform cannot say.
 */
export enum DeviceType {
  UNKNOWN = 0,
  PHONE = 1,
  TABLET = 2,
  DESKTOP = 3,
  TV = 4,
}
const device = nativeDeviceDescription();
export const isDevice = nativeEmulatorStatus() === false;
export const brand: string | null = "Roku";
export const manufacturer: string | null = device.vendor ?? "Roku";
export const modelName: string | null = device.modelName ?? device.model ?? null;
export const modelId: string | null = device.model ?? null;
export const designName: string | null = null;
export const productName: string | null = null;
export const deviceYearClass: number | null = null;
export const totalMemory: number | null = null;
export const supportedCpuArchitectures: string[] | null = null;
export const osName: string | null = "Roku OS";
export const osVersion: string | null = device.osVersion ?? null;
export const osBuildId: string | null = device.osBuild ?? null;
export const osInternalBuildId: string | null = device.osBuild ?? null;
export const osBuildFingerprint: string | null = null;
export const platformApiLevel: number | null = null;
export const deviceName: string | null = modelName;
export const deviceType: DeviceType | null = DeviceType.TV;

export const getDeviceTypeAsync = (): Promise<DeviceType> => Promise.resolve(DeviceType.TV);
const unavailable = (name: string) =>
  Promise.reject(new RokuHostError("C03_EXPO_DEVICE", `${name} is not available on Roku`));
export const getUptimeAsync = (): Promise<number> => unavailable("getUptimeAsync");
export const getMaxMemoryAsync = (): Promise<number> => unavailable("getMaxMemoryAsync");
export async function isRootedExperimentalAsync(): Promise<boolean> {
  throw new RokuHostError("C03_DEVICE_INTEGRITY", "Rooting status is unknown on Roku");
}
export async function isSideLoadingEnabledAsync(): Promise<boolean> {
  // Roku app info identifies a sideloaded channel by its dev ID.
  if (nativeDeviceDescription().appId === "dev") return true;
  throw new RokuHostError("C03_DEVICE_INTEGRITY", "Sideloading status is unknown for this channel");
}
export const getPlatformFeaturesAsync = (): Promise<string[]> => Promise.resolve([]);
export const hasPlatformFeatureAsync = (_feature: string): Promise<boolean> =>
  Promise.resolve(false);
