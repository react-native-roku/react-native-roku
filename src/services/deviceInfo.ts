import { nativeDeviceDescription, nativeEmulatorStatus } from "../react-native/environment";
import { RokuHostError } from "../scene/sceneGraph.types";

/**
 * `react-native-device-info` on Roku. Facts the device and the installed
 * channel report (model, Roku OS version, the channel's version, Roku's
 * per-channel device ID) come from them; everything a TV does not have answers
 * the way the library does on a platform without it: `"unknown"`, `-1`,
 * `false` or an empty list.
 */

const device = () => nativeDeviceDescription();
const known = (value: string | undefined) => value ?? "unknown";
const resolved = <T>(value: T) => Promise.resolve(value);
const manifestVersion = () => device().appVersion?.split(".") ?? [];

export const getApplicationName = (): string => known(device().appTitle);
export const getBundleId = (): string => known(device().appId);
/** The channel's version, `major.minor.build` from roku.config.json (or package.json). */
export const getVersion = (): string => known(device().appVersion);
/** The channel manifest's `build_version`. */
export const getBuildNumber = (): string => manifestVersion()[2] ?? "unknown";
export const getReadableVersion = (): string => `${getVersion()}.${getBuildNumber()}`;
/** Roku's ID for this device and channel (`channelClientId`). */
export const getUniqueIdSync = (): string => known(device().uniqueId);
export const getUniqueId = (): Promise<string> => resolved(getUniqueIdSync());
export const syncUniqueId = getUniqueId;
export const getInstanceId = getUniqueId;
export const getInstanceIdSync = getUniqueIdSync;
export const getAndroidId = (): Promise<string> => resolved("unknown");
export const getAndroidIdSync = (): string => "unknown";
/** The model number, such as `4850X`. */
export const getDeviceId = (): string => known(device().model);
/** The model's name, such as `Ultra`. */
export const getModel = (): string => known(device().modelName ?? device().model);
export const getBrand = (): string => "Roku";
export const getManufacturerSync = (): string => device().vendor ?? "Roku";
export const getManufacturer = (): Promise<string> => resolved(getManufacturerSync());
export const getDeviceNameSync = (): string => getModel();
export const getDeviceName = (): Promise<string> => resolved(getDeviceNameSync());
export const getSystemName = (): string => "Roku OS";
export const getSystemVersion = (): string => known(device().osVersion);
export const getBuildIdSync = (): string => known(device().osBuild);
export const getBuildId = (): Promise<string> => resolved(getBuildIdSync());
export const getDeviceType = (): string => "Tv";
export const getDeviceTypeSync = getDeviceType;
export const isTablet = (): boolean => false;
export const isDisplayZoomed = (): boolean => false;
export const hasNotch = (): boolean => false;
export const hasDynamicIsland = (): boolean => false;
export function isEmulatorSync(): boolean {
  const status = nativeEmulatorStatus();
  if (status === undefined)
    throw new RokuHostError(
      "C03_DEVICE_INTEGRITY",
      "Emulator status is unknown without a Roku model",
    );
  return status;
}
export const isEmulator = async (): Promise<boolean> => isEmulatorSync();
export const isLandscapeSync = (): boolean => true;
export const isLandscape = (): Promise<boolean> => resolved(true);
export const getFontScale = (): Promise<number> => resolved(1);
export const getApiLevelSync = (): number => -1;
export const getApiLevel = (): Promise<number> => resolved(-1);
export const getCarrierSync = (): string => "unknown";
export const getCarrier = (): Promise<string> => resolved("unknown");
export const getIpAddressSync = (): string => "unknown";
export const getIpAddress = (): Promise<string> => resolved("unknown");
export const getMacAddressSync = (): string => "unknown";
export const getMacAddress = (): Promise<string> => resolved("unknown");
export const getUserAgentSync = (): string => "unknown";
export const getUserAgent = (): Promise<string> => resolved("unknown");
export const getTotalMemorySync = (): number => -1;
export const getTotalMemory = (): Promise<number> => resolved(-1);
export const getUsedMemorySync = (): number => -1;
export const getUsedMemory = (): Promise<number> => resolved(-1);
export const getMaxMemorySync = (): number => -1;
export const getMaxMemory = (): Promise<number> => resolved(-1);
export const getTotalDiskCapacitySync = (): number => -1;
export const getTotalDiskCapacity = (): Promise<number> => resolved(-1);
export const getFreeDiskStorageSync = (): number => -1;
export const getFreeDiskStorage = (): Promise<number> => resolved(-1);
export const getBatteryLevelSync = (): number => -1;
export const getBatteryLevel = (): Promise<number> => resolved(-1);
export const isBatteryChargingSync = (): boolean => false;
export const isBatteryCharging = (): Promise<boolean> => resolved(false);
export const getPowerStateSync = (): Record<string, never> => ({});
export const getPowerState = (): Promise<Record<string, never>> => resolved({});
export const isAirplaneModeSync = (): boolean => false;
export const isAirplaneMode = (): Promise<boolean> => resolved(false);
export const isLocationEnabledSync = (): boolean => false;
export const isLocationEnabled = (): Promise<boolean> => resolved(false);
export const isHeadphonesConnectedSync = (): boolean => false;
export const isHeadphonesConnected = (): Promise<boolean> => resolved(false);
export const isPinOrFingerprintSetSync = (): boolean => false;
export const isPinOrFingerprintSet = (): Promise<boolean> => resolved(false);
export const getFirstInstallTimeSync = (): number => -1;
export const getFirstInstallTime = (): Promise<number> => resolved(-1);
export const getLastUpdateTimeSync = (): number => -1;
export const getLastUpdateTime = (): Promise<number> => resolved(-1);
export const getInstallerPackageNameSync = (): string => "unknown";
export const getInstallerPackageName = (): Promise<string> => resolved("unknown");
export const supportedAbisSync = (): string[] => [];
export const supportedAbis = (): Promise<string[]> => resolved([]);
export const hasSystemFeatureSync = (_feature: string): boolean => false;
export const hasSystemFeature = (_feature: string): Promise<boolean> => resolved(false);
export const getSystemAvailableFeaturesSync = (): string[] => [];
export const getSystemAvailableFeatures = (): Promise<string[]> => resolved([]);

/** Android build facts a Roku does not have, as the library answers elsewhere. */
export const getBaseOsSync = (): string => "unknown";
export const getBaseOs = (): Promise<string> => resolved("unknown");
export const getSerialNumberSync = (): string => "unknown";
export const getSerialNumber = (): Promise<string> => resolved("unknown");
export const getBootloaderSync = (): string => "unknown";
export const getBootloader = (): Promise<string> => resolved("unknown");
export const getHardwareSync = (): string => "unknown";
export const getHardware = (): Promise<string> => resolved("unknown");
export const getDeviceSync = (): string => "unknown";
export const getDevice = (): Promise<string> => resolved("unknown");
export const getProductSync = (): string => "unknown";
export const getProduct = (): Promise<string> => resolved("unknown");
export const getHostSync = (): string => "unknown";
export const getHost = (): Promise<string> => resolved("unknown");
export const getFingerprintSync = (): string => "unknown";
export const getFingerprint = (): Promise<string> => resolved("unknown");
export const getTagsSync = (): string => "unknown";
export const getTags = (): Promise<string> => resolved("unknown");
export const getTypeSync = (): string => "unknown";
export const getType = (): Promise<string> => resolved("unknown");
export const getCodenameSync = (): string => "unknown";
export const getCodename = (): Promise<string> => resolved("unknown");
export const getIncrementalSync = (): string => "unknown";
export const getIncremental = (): Promise<string> => resolved("unknown");
export const getSecurityPatchSync = (): string => "unknown";
export const getSecurityPatch = (): Promise<string> => resolved("unknown");
export const getDisplaySync = (): string => "unknown";
export const getDisplay = (): Promise<string> => resolved("unknown");
export const getRadioVersionSync = (): string => "unknown";
export const getRadioVersion = (): Promise<string> => resolved("unknown");
export const isMouseConnectedSync = (): boolean => false;
export const isMouseConnected = (): Promise<boolean> => resolved(false);
export const isKeyboardConnectedSync = (): boolean => false;
export const isKeyboardConnected = (): Promise<boolean> => resolved(false);
export const isTabletmodeSync = (): boolean => false;
export const isTabletmode = (): Promise<boolean> => resolved(false);
export const getPreviewSdkIntSync = (): number => -1;
export const getPreviewSdkInt = (): Promise<number> => resolved(-1);
export const getSupportedAbisSync = supportedAbisSync;
export const getSupportedAbis = supportedAbis;

/** The library's hooks answer at once: nothing here changes while the app runs. */
const settled = <T>(result: T) => ({ loading: false, result });
export const useBatteryLevel = (): number | null => null;
export const useBatteryLevelIsLow = (): number | null => null;
export const usePowerState = (): Record<string, never> => ({});
export const useIsHeadphonesConnected = () => settled(false);
export const useIsEmulator = () => settled(isEmulatorSync());
export const useFirstInstallTime = () => settled(-1);
export const useDeviceName = () => settled(getDeviceNameSync());
export const useManufacturer = () => settled(getManufacturerSync());
export const useHasSystemFeature = (_feature: string) => settled(false);

const DeviceInfo = Object.freeze({
  getBaseOs,
  getBaseOsSync,
  getSerialNumber,
  getSerialNumberSync,
  getBootloader,
  getBootloaderSync,
  getHardware,
  getHardwareSync,
  getDevice,
  getDeviceSync,
  getProduct,
  getProductSync,
  getHost,
  getHostSync,
  getFingerprint,
  getFingerprintSync,
  getTags,
  getTagsSync,
  getType,
  getTypeSync,
  getCodename,
  getCodenameSync,
  getIncremental,
  getIncrementalSync,
  getSecurityPatch,
  getSecurityPatchSync,
  getDisplay,
  getDisplaySync,
  getRadioVersion,
  getRadioVersionSync,
  isMouseConnected,
  isMouseConnectedSync,
  isKeyboardConnected,
  isKeyboardConnectedSync,
  isTabletmode,
  isTabletmodeSync,
  getPreviewSdkInt,
  getPreviewSdkIntSync,
  getSupportedAbis,
  getSupportedAbisSync,

  getApplicationName,
  getBundleId,
  getVersion,
  getBuildNumber,
  getReadableVersion,
  getUniqueId,
  getUniqueIdSync,
  syncUniqueId,
  getInstanceId,
  getInstanceIdSync,
  getAndroidId,
  getAndroidIdSync,
  getDeviceId,
  getModel,
  getBrand,
  getManufacturer,
  getManufacturerSync,
  getDeviceName,
  getDeviceNameSync,
  getSystemName,
  getSystemVersion,
  getBuildId,
  getBuildIdSync,
  getDeviceType,
  getDeviceTypeSync,
  isTablet,
  isDisplayZoomed,
  hasNotch,
  hasDynamicIsland,
  isEmulator,
  isEmulatorSync,
  isLandscape,
  isLandscapeSync,
  getFontScale,
  getApiLevel,
  getApiLevelSync,
  getCarrier,
  getCarrierSync,
  getIpAddress,
  getIpAddressSync,
  getMacAddress,
  getMacAddressSync,
  getUserAgent,
  getUserAgentSync,
  getTotalMemory,
  getTotalMemorySync,
  getUsedMemory,
  getUsedMemorySync,
  getMaxMemory,
  getMaxMemorySync,
  getTotalDiskCapacity,
  getTotalDiskCapacitySync,
  getFreeDiskStorage,
  getFreeDiskStorageSync,
  getBatteryLevel,
  getBatteryLevelSync,
  isBatteryCharging,
  isBatteryChargingSync,
  getPowerState,
  getPowerStateSync,
  isAirplaneMode,
  isAirplaneModeSync,
  isLocationEnabled,
  isLocationEnabledSync,
  isHeadphonesConnected,
  isHeadphonesConnectedSync,
  isPinOrFingerprintSet,
  isPinOrFingerprintSetSync,
  getFirstInstallTime,
  getFirstInstallTimeSync,
  getLastUpdateTime,
  getLastUpdateTimeSync,
  getInstallerPackageName,
  getInstallerPackageNameSync,
  supportedAbis,
  supportedAbisSync,
  hasSystemFeature,
  hasSystemFeatureSync,
  getSystemAvailableFeatures,
  getSystemAvailableFeaturesSync,
  useBatteryLevel,
  useBatteryLevelIsLow,
  usePowerState,
  useIsHeadphonesConnected,
  useIsEmulator,
  useFirstInstallTime,
  useDeviceName,
  useManufacturer,
  useHasSystemFeature,
});
export default DeviceInfo;
