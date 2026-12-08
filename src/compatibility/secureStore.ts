// Import-compatible fallbacks for upstream APIs that Roku cannot implement.
import { unavailableFunction } from "../host/adapterFallbacks";

export const canUseBiometricAuthentication = /* @__PURE__ */ unavailableFunction(
  "expo-secure-store.canUseBiometricAuthentication",
  () => false,
);
export const getItem = /* @__PURE__ */ unavailableFunction("expo-secure-store.getItem", () => null);
export const isAvailableAsync = /* @__PURE__ */ unavailableFunction(
  "expo-secure-store.isAvailableAsync",
  () => Promise.resolve(false),
);
export const setItem = /* @__PURE__ */ unavailableFunction(
  "expo-secure-store.setItem",
  () => undefined,
);
