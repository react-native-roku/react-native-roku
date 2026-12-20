// Import-compatible fallbacks for upstream APIs that Roku cannot implement.
import { unavailableFunction } from "../host/adapterFallbacks";

export const createNativeTabsProps = /* @__PURE__ */ unavailableFunction(
  "expo-router/native-tabs.createNativeTabsProps",
  () => ({}),
);
