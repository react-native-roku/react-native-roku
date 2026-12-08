// Import-compatible fallbacks for upstream APIs that Roku cannot implement.
import { unavailableFunction } from "../host/adapterFallbacks";

export const getAppleStoreEnvironmentAsync = /* @__PURE__ */ unavailableFunction(
  "expo-application.getAppleStoreEnvironmentAsync",
  () => Promise.resolve(null),
);
export const getIosApplicationReleaseTypeAsync = /* @__PURE__ */ unavailableFunction(
  "expo-application.getIosApplicationReleaseTypeAsync",
  () => Promise.resolve(0),
);
export const getIosPushNotificationServiceEnvironmentAsync = /* @__PURE__ */ unavailableFunction(
  "expo-application.getIosPushNotificationServiceEnvironmentAsync",
  () => Promise.resolve(null),
);
