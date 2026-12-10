/**
 * Roku implementation of the `RNCSafeAreaContext` native module.
 *
 * react-native-roku finds this file through the "react-native-roku" entry in
 * package.json and calls the default export once, the first time the library
 * asks for the module (while it is imported). The only thing the library reads
 * from it is `getConstants().initialWindowMetrics`, which becomes the exported
 * `initialWindowMetrics`: the insets and the frame of a view that fills the
 * window. See metrics.ts for what Roku can say about its safe area.
 *
 * The module is optional in the library (`TurboModuleRegistry.get`, and the
 * read is guarded), so a window with no size yet answers no metrics and the
 * library falls back to the provider's first event.
 */
import { Dimensions } from "react-native";
import { windowMetrics, type Metrics } from "./metrics.ts";

/** The constants the library's spec (src/specs/NativeSafeAreaContext.ts) declares. */
export interface SafeAreaContextModule {
  getConstants(): { initialWindowMetrics?: Metrics };
}

export default function createSafeAreaContext(_platform?: unknown): SafeAreaContextModule {
  return {
    getConstants() {
      let metrics: Metrics | null = null;
      try {
        metrics = windowMetrics(Dimensions.get("window"));
      } catch {
        // No window yet: no initial metrics, which the library accepts.
      }
      return metrics ? { initialWindowMetrics: metrics } : {};
    },
  };
}
