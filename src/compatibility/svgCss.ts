// Import-compatible fallbacks for upstream APIs that Roku cannot implement.
import { unavailableFunction } from "../host/adapterFallbacks";

export const inlineStyles = /* @__PURE__ */ unavailableFunction(
  "react-native-svg/css.inlineStyles",
  () => ({ children: [], parent: null, tag: "", props: {}, Tag: undefined }),
);
export const loadLocalRawResource = /* @__PURE__ */ unavailableFunction(
  "react-native-svg/css.loadLocalRawResource",
  () => Promise.resolve(undefined),
);
