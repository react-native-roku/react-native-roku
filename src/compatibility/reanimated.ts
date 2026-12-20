// Import-compatible fallbacks for upstream APIs that Roku cannot implement.
import {
  unavailableClass,
  unavailableComponent,
  unavailableFunction,
  unavailableHook,
} from "../host/adapterFallbacks";

export const DynamicColorIOS = /* @__PURE__ */ unavailableFunction(
  "react-native-reanimated.DynamicColorIOS",
  () => undefined,
);
export const IOSReferenceFrame = /* @__PURE__ */ Object.freeze({
  XArbitraryZVertical: 0,
  XArbitraryCorrectedZVertical: 1,
  XMagneticNorthZVertical: 2,
  XTrueNorthZVertical: 3,
  Auto: 4,
});
export const InterfaceOrientation = /* @__PURE__ */ Object.freeze({
  ROTATION_0: 0,
  ROTATION_90: 90,
  ROTATION_180: 180,
  ROTATION_270: 270,
});
export const NativeEventsManager = /* @__PURE__ */ unavailableClass(
  "react-native-reanimated.NativeEventsManager",
  () => ({}),
);
export const PerformanceMonitor = /* @__PURE__ */ unavailableComponent(
  "react-native-reanimated.PerformanceMonitor",
);
export const PlatformColor = /* @__PURE__ */ unavailableFunction(
  "react-native-reanimated.PlatformColor",
  () => undefined,
);
export const Reanimated3DefaultSpringConfigWithDuration = { duration: 0, dampingRatio: 0 };
export const ScreenTransition = {
  SwipeRight: { topScreenStyle: () => null, belowTopScreenStyle: () => null },
  SwipeLeft: { topScreenStyle: () => null, belowTopScreenStyle: () => null },
  SwipeDown: { topScreenStyle: () => null, belowTopScreenStyle: () => null },
  SwipeUp: { topScreenStyle: () => null, belowTopScreenStyle: () => null },
  Horizontal: { topScreenStyle: () => null, belowTopScreenStyle: () => null },
  Vertical: { topScreenStyle: () => null, belowTopScreenStyle: () => null },
  TwoDimensional: { topScreenStyle: () => null, belowTopScreenStyle: () => null },
  SwipeRightFade: { topScreenStyle: () => null, belowTopScreenStyle: () => null },
};
export const SensorType = /* @__PURE__ */ Object.freeze({
  ACCELEROMETER: 1,
  GYROSCOPE: 2,
  GRAVITY: 3,
  MAGNETIC_FIELD: 4,
  ROTATION: 5,
});
export const SharedTransitionBoundary = /* @__PURE__ */ unavailableComponent(
  "react-native-reanimated.SharedTransitionBoundary",
);
export const SnappySpringConfigWithDuration = {
  duration: 0,
  dampingRatio: 0,
  overshootClamping: false,
};
export const WigglySpringConfigWithDuration = { duration: 0, dampingRatio: 0 };
export const advanceAnimationByFrame = /* @__PURE__ */ unavailableFunction(
  "react-native-reanimated.advanceAnimationByFrame",
  () => undefined,
);
export const advanceAnimationByTime = /* @__PURE__ */ unavailableFunction(
  "react-native-reanimated.advanceAnimationByTime",
  () => undefined,
);
export const convertToRGBA = /* @__PURE__ */ unavailableFunction(
  "react-native-reanimated.convertToRGBA",
  () => [0, 0, 0, 0],
);
export const createAnimatedPropAdapter = /* @__PURE__ */ unavailableFunction(
  "react-native-reanimated.createAnimatedPropAdapter",
  () => () => {},
);
export const createCSSAnimatedComponent = /* @__PURE__ */ unavailableFunction(
  "react-native-reanimated.createCSSAnimatedComponent",
  () => () => undefined,
);
export const css = {
  create: () => ({}),
  keyframes: () => ({ cssRules: null, cssText: "", length: 0, name: "" }),
};
export const cubicBezier = /* @__PURE__ */ unavailableFunction(
  "react-native-reanimated.cubicBezier",
  () => ({
    x1: 0,
    y1: 0,
    x2: 0,
    y2: 0,
    toString: () => "",
    normalize: () => ({ name: "", x1: 0, y1: 0, x2: 0, y2: 0 }),
  }),
);
export const defineAnimation = /* @__PURE__ */ unavailableFunction(
  "react-native-reanimated.defineAnimation",
  () => ({ onFrame: () => false, onStart: () => undefined, styleAnimations: undefined }),
);
export const finishScreenTransition = /* @__PURE__ */ unavailableFunction(
  "react-native-reanimated.finishScreenTransition",
  () => undefined,
);
export const getAnimatedStyle = /* @__PURE__ */ unavailableFunction(
  "react-native-reanimated.getAnimatedStyle",
  () => undefined,
);
export const getDynamicFeatureFlag = /* @__PURE__ */ unavailableFunction(
  "react-native-reanimated.getDynamicFeatureFlag",
  () => false,
);
export const getRelativeCoords = /* @__PURE__ */ unavailableFunction(
  "react-native-reanimated.getRelativeCoords",
  () => null,
);
export const getStaticFeatureFlag = /* @__PURE__ */ unavailableFunction(
  "react-native-reanimated.getStaticFeatureFlag",
  () => false,
);
export const getUseOfValueInStyleWarning = /* @__PURE__ */ unavailableFunction(
  "react-native-reanimated.getUseOfValueInStyleWarning",
  () => "",
);
export const getViewProp = /* @__PURE__ */ unavailableFunction(
  "react-native-reanimated.getViewProp",
  () => Promise.resolve(undefined),
);
export const isColor = /* @__PURE__ */ unavailableFunction(
  "react-native-reanimated.isColor",
  () => false,
);
export const linear = /* @__PURE__ */ unavailableFunction("react-native-reanimated.linear", () => ({
  points: [],
  toString: () => "",
  normalize: () => ({ name: "", points: null }),
  canonicalize: undefined,
}));
export const processColor = /* @__PURE__ */ unavailableFunction(
  "react-native-reanimated.processColor",
  () => 0,
);
export const setDynamicFeatureFlag = /* @__PURE__ */ unavailableFunction(
  "react-native-reanimated.setDynamicFeatureFlag",
  () => undefined,
);
export const setGestureState = /* @__PURE__ */ unavailableFunction(
  "react-native-reanimated.setGestureState",
  () => undefined,
);
export const setNativeProps = /* @__PURE__ */ unavailableFunction(
  "react-native-reanimated.setNativeProps",
  () => undefined,
);
export const setUpTests = /* @__PURE__ */ unavailableFunction(
  "react-native-reanimated.setUpTests",
  () => undefined,
);
export const startMapper = /* @__PURE__ */ unavailableFunction(
  "react-native-reanimated.startMapper",
  () => 0,
);
export const startScreenTransition = /* @__PURE__ */ unavailableFunction(
  "react-native-reanimated.startScreenTransition",
  () => undefined,
);
export const steps = /* @__PURE__ */ unavailableFunction("react-native-reanimated.steps", () => ({
  stepsNumber: 0,
  modifier: "",
  toString: () => "",
  normalize: () => ({ name: "", points: null }),
  jumpNone: undefined,
  jumpStart: undefined,
  jumpEnd: undefined,
  jumpBoth: undefined,
  withName: undefined,
}));
export const stopMapper = /* @__PURE__ */ unavailableFunction(
  "react-native-reanimated.stopMapper",
  () => undefined,
);
export const useAnimatedSensor = /* @__PURE__ */ unavailableHook(
  "react-native-reanimated.useAnimatedSensor",
  () => ({
    isAvailable: false,
    sensor: {
      value: {
        x: 0,
        y: 0,
        z: 0,
        qw: 1,
        qx: 0,
        qy: 0,
        qz: 0,
        yaw: 0,
        pitch: 0,
        roll: 0,
        interfaceOrientation: 0,
      },
    },
    unregister() {},
    config: {},
  }),
);
export const useComposedEventHandler = /* @__PURE__ */ unavailableHook(
  "react-native-reanimated.useComposedEventHandler",
  () => () => {},
);
export const useTimestamp = /* @__PURE__ */ unavailableHook(
  "react-native-reanimated.useTimestamp",
  () => ({ value: 0 }),
);
export const withClamp = /* @__PURE__ */ unavailableFunction(
  "react-native-reanimated.withClamp",
  () => ({ toString: () => "", valueOf: () => "", toLocaleString: () => "" }),
);
export const withReanimatedTimer = /* @__PURE__ */ unavailableFunction(
  "react-native-reanimated.withReanimatedTimer",
  () => undefined,
);
