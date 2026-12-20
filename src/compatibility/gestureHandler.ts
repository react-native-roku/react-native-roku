// Import-compatible fallbacks for upstream APIs that Roku cannot implement.
import {
  unavailableComponent,
  unavailableFunction,
  unavailableHook,
} from "../host/adapterFallbacks";

export const GestureDetectorType = /* @__PURE__ */ Object.freeze({
  Native: 0,
  Virtual: 1,
  Intercepting: 2,
});
export const GestureStateManager = { begin() {}, activate() {}, fail() {}, end() {} };
export const HoverEffect = /* @__PURE__ */ Object.freeze({ NONE: 0, LIFT: 1, HIGHLIGHT: 2 });
export const InterceptingGestureDetector = /* @__PURE__ */ unavailableComponent(
  "react-native-gesture-handler.InterceptingGestureDetector",
);
export const LegacyBaseButton = /* @__PURE__ */ unavailableComponent(
  "react-native-gesture-handler.LegacyBaseButton",
);
export const LegacyBorderlessButton = /* @__PURE__ */ unavailableComponent(
  "react-native-gesture-handler.LegacyBorderlessButton",
);
export const LegacyDrawerLayoutAndroid = /* @__PURE__ */ unavailableComponent(
  "react-native-gesture-handler.LegacyDrawerLayoutAndroid",
);
export const LegacyFlatList = /* @__PURE__ */ unavailableComponent(
  "react-native-gesture-handler.LegacyFlatList",
);
export const LegacyPressable = /* @__PURE__ */ unavailableComponent(
  "react-native-gesture-handler.LegacyPressable",
);
export const LegacyRawButton = /* @__PURE__ */ unavailableComponent(
  "react-native-gesture-handler.LegacyRawButton",
);
export const LegacyRectButton = /* @__PURE__ */ unavailableComponent(
  "react-native-gesture-handler.LegacyRectButton",
);
export const LegacyRefreshControl = /* @__PURE__ */ unavailableComponent(
  "react-native-gesture-handler.LegacyRefreshControl",
);
export const LegacyScrollView = /* @__PURE__ */ unavailableComponent(
  "react-native-gesture-handler.LegacyScrollView",
);
export const LegacySwitch = /* @__PURE__ */ unavailableComponent(
  "react-native-gesture-handler.LegacySwitch",
);
export const LegacyText = /* @__PURE__ */ unavailableComponent(
  "react-native-gesture-handler.LegacyText",
);
export const LegacyTextInput = /* @__PURE__ */ unavailableComponent(
  "react-native-gesture-handler.LegacyTextInput",
);
export const Pressable = /* @__PURE__ */ unavailableComponent(
  "react-native-gesture-handler.Pressable",
);
export const RawButton = /* @__PURE__ */ unavailableComponent(
  "react-native-gesture-handler.RawButton",
);
export const RefreshControl = /* @__PURE__ */ unavailableComponent(
  "react-native-gesture-handler.RefreshControl",
);
export const Touchable = /* @__PURE__ */ unavailableComponent(
  "react-native-gesture-handler.Touchable",
);
export const TouchableNativeFeedback = /* @__PURE__ */ unavailableComponent(
  "react-native-gesture-handler.TouchableNativeFeedback",
);
export const VirtualGestureDetector = /* @__PURE__ */ unavailableComponent(
  "react-native-gesture-handler.VirtualGestureDetector",
);
export const legacy_createNativeWrapper = /* @__PURE__ */ unavailableFunction(
  "react-native-gesture-handler.legacy_createNativeWrapper",
  () =>
    ({ children }: { children?: import("react").ReactNode }) =>
      children,
);
export const useCompetingGestures = /* @__PURE__ */ unavailableHook(
  "react-native-gesture-handler.useCompetingGestures",
  () => ({
    handlerTags: [],
    type: "",
    config: { shouldUseReanimatedDetector: false, dispatchesAnimatedEvents: false },
    detectorCallbacks: {
      jsEventHandler: () => undefined,
      reanimatedEventHandler: () => undefined,
      animatedEventHandler: {},
    },
    externalSimultaneousHandlers: [],
    gestures: [],
  }),
);
export const useExclusiveGestures = /* @__PURE__ */ unavailableHook(
  "react-native-gesture-handler.useExclusiveGestures",
  () => ({
    handlerTags: [],
    type: "",
    config: { shouldUseReanimatedDetector: false, dispatchesAnimatedEvents: false },
    detectorCallbacks: {
      jsEventHandler: () => undefined,
      reanimatedEventHandler: () => undefined,
      animatedEventHandler: {},
    },
    externalSimultaneousHandlers: [],
    gestures: [],
  }),
);
export const useFlingGesture = /* @__PURE__ */ unavailableHook(
  "react-native-gesture-handler.useFlingGesture",
  () => ({
    handlerTag: 0,
    type: "",
    config: {},
    detectorCallbacks: {
      jsEventHandler: () => undefined,
      reanimatedEventHandler: () => undefined,
      animatedEventHandler: {},
    },
    gestureRelations: { simultaneousHandlers: [], waitFor: [], blocksHandlers: [] },
  }),
);
export const useHoverGesture = /* @__PURE__ */ unavailableHook(
  "react-native-gesture-handler.useHoverGesture",
  () => ({
    handlerTag: 0,
    type: "",
    config: { hoverEffect: 0 },
    detectorCallbacks: {
      jsEventHandler: () => undefined,
      reanimatedEventHandler: () => undefined,
      animatedEventHandler: {},
    },
    gestureRelations: { simultaneousHandlers: [], waitFor: [], blocksHandlers: [] },
  }),
);
export const useLongPressGesture = /* @__PURE__ */ unavailableHook(
  "react-native-gesture-handler.useLongPressGesture",
  () => ({
    handlerTag: 0,
    type: "",
    config: {},
    detectorCallbacks: {
      jsEventHandler: () => undefined,
      reanimatedEventHandler: () => undefined,
      animatedEventHandler: {},
    },
    gestureRelations: { simultaneousHandlers: [], waitFor: [], blocksHandlers: [] },
  }),
);
export const useManualGesture = /* @__PURE__ */ unavailableHook(
  "react-native-gesture-handler.useManualGesture",
  () => ({
    handlerTag: 0,
    type: "",
    config: {},
    detectorCallbacks: {
      jsEventHandler: () => undefined,
      reanimatedEventHandler: () => undefined,
      animatedEventHandler: {},
    },
    gestureRelations: { simultaneousHandlers: [], waitFor: [], blocksHandlers: [] },
  }),
);
export const useNativeGesture = /* @__PURE__ */ unavailableHook(
  "react-native-gesture-handler.useNativeGesture",
  () => ({
    handlerTag: 0,
    type: "",
    config: {},
    detectorCallbacks: {
      jsEventHandler: () => undefined,
      reanimatedEventHandler: () => undefined,
      animatedEventHandler: {},
    },
    gestureRelations: { simultaneousHandlers: [], waitFor: [], blocksHandlers: [] },
  }),
);
export const usePanGesture = /* @__PURE__ */ unavailableHook(
  "react-native-gesture-handler.usePanGesture",
  () => ({
    handlerTag: 0,
    type: "",
    config: {},
    detectorCallbacks: {
      jsEventHandler: () => undefined,
      reanimatedEventHandler: () => undefined,
      animatedEventHandler: {},
    },
    gestureRelations: { simultaneousHandlers: [], waitFor: [], blocksHandlers: [] },
  }),
);
export const usePinchGesture = /* @__PURE__ */ unavailableHook(
  "react-native-gesture-handler.usePinchGesture",
  () => ({
    handlerTag: 0,
    type: "",
    config: {},
    detectorCallbacks: {
      jsEventHandler: () => undefined,
      reanimatedEventHandler: () => undefined,
      animatedEventHandler: {},
    },
    gestureRelations: { simultaneousHandlers: [], waitFor: [], blocksHandlers: [] },
  }),
);
export const useRotationGesture = /* @__PURE__ */ unavailableHook(
  "react-native-gesture-handler.useRotationGesture",
  () => ({
    handlerTag: 0,
    type: "",
    config: {},
    detectorCallbacks: {
      jsEventHandler: () => undefined,
      reanimatedEventHandler: () => undefined,
      animatedEventHandler: {},
    },
    gestureRelations: { simultaneousHandlers: [], waitFor: [], blocksHandlers: [] },
  }),
);
export const useSimultaneousGestures = /* @__PURE__ */ unavailableHook(
  "react-native-gesture-handler.useSimultaneousGestures",
  () => ({
    handlerTags: [],
    type: "",
    config: { shouldUseReanimatedDetector: false, dispatchesAnimatedEvents: false },
    detectorCallbacks: {
      jsEventHandler: () => undefined,
      reanimatedEventHandler: () => undefined,
      animatedEventHandler: {},
    },
    externalSimultaneousHandlers: [],
    gestures: [],
  }),
);
export const useTapGesture = /* @__PURE__ */ unavailableHook(
  "react-native-gesture-handler.useTapGesture",
  () => ({
    handlerTag: 0,
    type: "",
    config: {},
    detectorCallbacks: {
      jsEventHandler: () => undefined,
      reanimatedEventHandler: () => undefined,
      animatedEventHandler: {},
    },
    gestureRelations: { simultaneousHandlers: [], waitFor: [], blocksHandlers: [] },
  }),
);
