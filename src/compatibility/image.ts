// Import-compatible fallbacks for upstream APIs that Roku cannot implement.
import { unavailableClass, unavailableHook } from "../host/adapterFallbacks";

export const ImageNativeModule = /* @__PURE__ */ unavailableClass(
  "expo-image.ImageNativeModule",
  () => ({}),
);
export const ImageRef = /* @__PURE__ */ unavailableClass("expo-image.ImageRef", () => ({}));
export const useImage = /* @__PURE__ */ unavailableHook("expo-image.useImage", () => null);
