// Import-compatible fallbacks for upstream APIs that Roku cannot implement.
import {
  unavailableClass,
  unavailableComponent,
  unavailableFunction,
  unavailableHook,
} from "../host/adapterFallbacks";

export const Cancellable = /* @__PURE__ */ unavailableClass(
  "@shopify/flash-list.Cancellable",
  () => ({}),
);
export const JSFPSMonitor = /* @__PURE__ */ unavailableClass(
  "@shopify/flash-list.JSFPSMonitor",
  () => ({}),
);
export const LayoutCommitObserver = /* @__PURE__ */ unavailableComponent(
  "@shopify/flash-list.LayoutCommitObserver",
);
export const autoScroll = /* @__PURE__ */ unavailableFunction(
  "@shopify/flash-list.autoScroll",
  () => Promise.resolve(false),
);
export const useBenchmark = /* @__PURE__ */ unavailableHook(
  "@shopify/flash-list.useBenchmark",
  () => ({ startBenchmark() {}, isBenchmarkRunning: false }),
);
export const useDataMultiplier = /* @__PURE__ */ unavailableHook(
  "@shopify/flash-list.useDataMultiplier",
  () => [[]],
);
export const useFlashListContext = /* @__PURE__ */ unavailableHook(
  "@shopify/flash-list.useFlashListContext",
  () => ({
    layout: () => undefined,
    getRef: () => null,
    getParentRef: () => null,
    getScrollViewRef: () => undefined,
    getParentScrollViewRef: () => undefined,
  }),
);
export const useFlatListBenchmark = /* @__PURE__ */ unavailableHook(
  "@shopify/flash-list.useFlatListBenchmark",
  () => ({ startBenchmark() {}, isBenchmarkRunning: false }),
);
