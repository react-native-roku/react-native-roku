// Import-compatible fallbacks for upstream APIs that Roku cannot implement.
import { unavailableClass, unavailableHook } from "../host/adapterFallbacks";

/** @deprecated Import this API from expo-image. */
export const ImageNativeModule = /* @__PURE__ */ unavailableClass(
  "expo-image.ImageNativeModule",
  () => ({}),
);
/** @deprecated Import this API from expo-image. */
export const ImageRef = /* @__PURE__ */ unavailableClass("expo-image.ImageRef", () => ({}));
/** @deprecated Import this API from expo-image. */
export const useImage = /* @__PURE__ */ unavailableHook("expo-image.useImage", () => null);
