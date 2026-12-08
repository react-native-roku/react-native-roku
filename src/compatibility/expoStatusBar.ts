// Import-compatible fallbacks for upstream APIs that Roku cannot implement.
import { unavailableFunction } from "../host/adapterFallbacks";

export const setStatusBarHidden = /* @__PURE__ */ unavailableFunction(
  "expo-status-bar.setStatusBarHidden",
  () => undefined,
);
export const setStatusBarStyle = /* @__PURE__ */ unavailableFunction(
  "expo-status-bar.setStatusBarStyle",
  () => undefined,
);
