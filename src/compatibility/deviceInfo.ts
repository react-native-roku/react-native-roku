// Import-compatible fallbacks for upstream APIs that Roku cannot implement.
import { unavailableFunction, unavailableHook } from "../host/adapterFallbacks";

export const getAppSetId = /* @__PURE__ */ unavailableFunction(
  "react-native-device-info.getAppSetId",
  () => Promise.resolve({ id: "", scope: 0 }),
);
export const getAvailableLocationProviders = /* @__PURE__ */ unavailableFunction(
  "react-native-device-info.getAvailableLocationProviders",
  () => Promise.resolve({}),
);
export const getAvailableLocationProvidersSync = /* @__PURE__ */ unavailableFunction(
  "react-native-device-info.getAvailableLocationProvidersSync",
  () => ({}),
);
export const getBrightness = /* @__PURE__ */ unavailableFunction(
  "react-native-device-info.getBrightness",
  () => Promise.resolve(0),
);
export const getBrightnessSync = /* @__PURE__ */ unavailableFunction(
  "react-native-device-info.getBrightnessSync",
  () => 0,
);
export const getDeviceToken = /* @__PURE__ */ unavailableFunction(
  "react-native-device-info.getDeviceToken",
  () => Promise.resolve(""),
);
export const getFontScaleSync = /* @__PURE__ */ unavailableFunction(
  "react-native-device-info.getFontScaleSync",
  () => 0,
);
export const getFreeDiskStorageOld = /* @__PURE__ */ unavailableFunction(
  "react-native-device-info.getFreeDiskStorageOld",
  () => Promise.resolve(0),
);
export const getFreeDiskStorageOldSync = /* @__PURE__ */ unavailableFunction(
  "react-native-device-info.getFreeDiskStorageOldSync",
  () => 0,
);
export const getHostNames = /* @__PURE__ */ unavailableFunction(
  "react-native-device-info.getHostNames",
  () => Promise.resolve([]),
);
export const getHostNamesSync = /* @__PURE__ */ unavailableFunction(
  "react-native-device-info.getHostNamesSync",
  () => [],
);
export const getInstallReferrer = /* @__PURE__ */ unavailableFunction(
  "react-native-device-info.getInstallReferrer",
  () => Promise.resolve(""),
);
export const getInstallReferrerSync = /* @__PURE__ */ unavailableFunction(
  "react-native-device-info.getInstallReferrerSync",
  () => "",
);
export const getStartupTime = /* @__PURE__ */ unavailableFunction(
  "react-native-device-info.getStartupTime",
  () => Promise.resolve(0),
);
export const getStartupTimeSync = /* @__PURE__ */ unavailableFunction(
  "react-native-device-info.getStartupTimeSync",
  () => 0,
);
export const getSupportedMediaTypeList = /* @__PURE__ */ unavailableFunction(
  "react-native-device-info.getSupportedMediaTypeList",
  () => Promise.resolve([]),
);
export const getSupportedMediaTypeListSync = /* @__PURE__ */ unavailableFunction(
  "react-native-device-info.getSupportedMediaTypeListSync",
  () => [],
);
export const getTotalDiskCapacityOld = /* @__PURE__ */ unavailableFunction(
  "react-native-device-info.getTotalDiskCapacityOld",
  () => Promise.resolve(0),
);
export const getTotalDiskCapacityOldSync = /* @__PURE__ */ unavailableFunction(
  "react-native-device-info.getTotalDiskCapacityOldSync",
  () => 0,
);
export const hasGms = /* @__PURE__ */ unavailableFunction("react-native-device-info.hasGms", () =>
  Promise.resolve(false),
);
export const hasGmsSync = /* @__PURE__ */ unavailableFunction(
  "react-native-device-info.hasGmsSync",
  () => false,
);
export const hasHms = /* @__PURE__ */ unavailableFunction("react-native-device-info.hasHms", () =>
  Promise.resolve(false),
);
export const hasHmsSync = /* @__PURE__ */ unavailableFunction(
  "react-native-device-info.hasHmsSync",
  () => false,
);
export const isBluetoothHeadphonesConnected = /* @__PURE__ */ unavailableFunction(
  "react-native-device-info.isBluetoothHeadphonesConnected",
  () => Promise.resolve(false),
);
export const isBluetoothHeadphonesConnectedSync = /* @__PURE__ */ unavailableFunction(
  "react-native-device-info.isBluetoothHeadphonesConnectedSync",
  () => false,
);
export const isCameraPresent = /* @__PURE__ */ unavailableFunction(
  "react-native-device-info.isCameraPresent",
  () => Promise.resolve(false),
);
export const isCameraPresentSync = /* @__PURE__ */ unavailableFunction(
  "react-native-device-info.isCameraPresentSync",
  () => false,
);
export const isLowBatteryLevel = /* @__PURE__ */ unavailableFunction(
  "react-native-device-info.isLowBatteryLevel",
  () => false,
);
export const isLowRamDevice = /* @__PURE__ */ unavailableFunction(
  "react-native-device-info.isLowRamDevice",
  () => false,
);
export const isTabletMode = /* @__PURE__ */ unavailableFunction(
  "react-native-device-info.isTabletMode",
  () => Promise.resolve(false),
);
export const isWiredHeadphonesConnected = /* @__PURE__ */ unavailableFunction(
  "react-native-device-info.isWiredHeadphonesConnected",
  () => Promise.resolve(false),
);
export const isWiredHeadphonesConnectedSync = /* @__PURE__ */ unavailableFunction(
  "react-native-device-info.isWiredHeadphonesConnectedSync",
  () => false,
);
export const supported32BitAbis = /* @__PURE__ */ unavailableFunction(
  "react-native-device-info.supported32BitAbis",
  () => Promise.resolve([]),
);
export const supported32BitAbisSync = /* @__PURE__ */ unavailableFunction(
  "react-native-device-info.supported32BitAbisSync",
  () => [],
);
export const supported64BitAbis = /* @__PURE__ */ unavailableFunction(
  "react-native-device-info.supported64BitAbis",
  () => Promise.resolve([]),
);
export const supported64BitAbisSync = /* @__PURE__ */ unavailableFunction(
  "react-native-device-info.supported64BitAbisSync",
  () => [],
);
export const useBrightness = /* @__PURE__ */ unavailableHook(
  "react-native-device-info.useBrightness",
  () => null,
);
export const useIsBluetoothHeadphonesConnected = /* @__PURE__ */ unavailableHook(
  "react-native-device-info.useIsBluetoothHeadphonesConnected",
  () => ({ loading: false, result: false }),
);
export const useIsWiredHeadphonesConnected = /* @__PURE__ */ unavailableHook(
  "react-native-device-info.useIsWiredHeadphonesConnected",
  () => ({ loading: false, result: false }),
);
