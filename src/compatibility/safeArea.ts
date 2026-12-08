// Import-compatible fallbacks for upstream APIs that Roku cannot implement.
import { unavailableFunction } from "../host/adapterFallbacks";

export const initialWindowSafeAreaInsets = null;
export const withSafeAreaInsets = /* @__PURE__ */ unavailableFunction(
  "react-native-safe-area-context.withSafeAreaInsets",
  () => undefined,
);
