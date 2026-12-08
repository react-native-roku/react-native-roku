// Import-compatible fallbacks for upstream APIs that Roku cannot implement.
import { createContext } from "react";
import { unavailableComponent, unavailableHook } from "../host/adapterFallbacks";

export const AndroidSoftInputModes = /* @__PURE__ */ Object.freeze({
  SOFT_INPUT_ADJUST_NOTHING: 48,
  SOFT_INPUT_ADJUST_PAN: 32,
  SOFT_INPUT_ADJUST_RESIZE: 16,
  SOFT_INPUT_ADJUST_UNSPECIFIED: 0,
  SOFT_INPUT_IS_FORWARD_NAVIGATION: 256,
  SOFT_INPUT_MASK_ADJUST: 240,
  SOFT_INPUT_MASK_STATE: 15,
  SOFT_INPUT_MODE_CHANGED: 512,
  SOFT_INPUT_STATE_ALWAYS_HIDDEN: 3,
  SOFT_INPUT_STATE_ALWAYS_VISIBLE: 5,
  SOFT_INPUT_STATE_HIDDEN: 2,
  SOFT_INPUT_STATE_UNCHANGED: 1,
  SOFT_INPUT_STATE_UNSPECIFIED: 0,
  SOFT_INPUT_STATE_VISIBLE: 4,
});
export const ClippingScrollView = /* @__PURE__ */ unavailableComponent(
  "react-native-keyboard-controller.ClippingScrollView",
);
export const DefaultKeyboardToolbarTheme = {
  light: { primary: undefined, disabled: undefined, background: "", ripple: undefined },
  dark: { primary: undefined, disabled: undefined, background: "", ripple: undefined },
};
export const FocusedInputEvents = { addListener: () => undefined };
export const KEYBOARD_BORDER_RADIUS = 0;
export const KEYBOARD_HAS_ROUNDED_CORNERS = false;
export const KeyboardBackgroundView = /* @__PURE__ */ unavailableComponent(
  "react-native-keyboard-controller.KeyboardBackgroundView",
);
export const KeyboardChatScrollView = /* @__PURE__ */ unavailableComponent(
  "react-native-keyboard-controller.KeyboardChatScrollView",
);
export const KeyboardContext = /* @__PURE__ */ createContext(undefined);
export const KeyboardController = {
  setDefaultMode: () => undefined,
  setInputMode: () => undefined,
  preload: () => undefined,
  setTranslucent: () => undefined,
  dismiss: () => Promise.resolve(undefined),
  setFocusTo: () => undefined,
  isVisible: () => false,
  state: () => ({
    height: 0,
    duration: 0,
    timestamp: 0,
    target: 0,
    type: undefined,
    appearance: "",
  }),
};
export const KeyboardControllerNative = {
  setDefaultMode: () => undefined,
  setInputMode: () => undefined,
  preload: () => undefined,
  setTranslucent: () => undefined,
  dismiss: () => undefined,
  setFocusTo: () => undefined,
  viewPositionInWindow: () => Promise.resolve(null),
  addListener: () => undefined,
  removeListeners: () => undefined,
  getConstants: () => ({ keyboardBorderRadius: 0 }),
};
export const KeyboardControllerView = /* @__PURE__ */ unavailableComponent(
  "react-native-keyboard-controller.KeyboardControllerView",
);
export const KeyboardControllerViewCommands = { synchronizeFocusedInputLayout: () => undefined };
export const KeyboardEffects = /* @__PURE__ */ unavailableComponent(
  "react-native-keyboard-controller.KeyboardEffects",
);
export const KeyboardEvents = { addListener: () => undefined };
export const KeyboardExtender = /* @__PURE__ */ unavailableComponent(
  "react-native-keyboard-controller.KeyboardExtender",
);
export const KeyboardGestureArea = /* @__PURE__ */ unavailableComponent(
  "react-native-keyboard-controller.KeyboardGestureArea",
);
export const KeyboardState = { UNKNOWN: 0, OPENING: 1, OPEN: 2, CLOSING: 3, CLOSED: 4 };
export const KeyboardStickyView = /* @__PURE__ */ unavailableComponent(
  "react-native-keyboard-controller.KeyboardStickyView",
);
export const KeyboardToolbar = /* @__PURE__ */ unavailableComponent(
  "react-native-keyboard-controller.KeyboardToolbar",
);
export const OverKeyboardView = /* @__PURE__ */ unavailableComponent(
  "react-native-keyboard-controller.OverKeyboardView",
);
export const RCTKeyboardExtender = /* @__PURE__ */ unavailableComponent(
  "react-native-keyboard-controller.RCTKeyboardExtender",
);
export const RCTKeyboardToolbarGroupView = /* @__PURE__ */ unavailableComponent(
  "react-native-keyboard-controller.RCTKeyboardToolbarGroupView",
);
export const RCTOverKeyboardView = /* @__PURE__ */ unavailableComponent(
  "react-native-keyboard-controller.RCTOverKeyboardView",
);
export const WindowDimensionsEvents = { addListener: () => undefined };
export const useAnimatedKeyboard = /* @__PURE__ */ unavailableHook(
  "react-native-keyboard-controller.useAnimatedKeyboard",
  () => ({ height: { value: 0 }, state: { value: 0 } }),
);
export const useFocusedInputHandler = /* @__PURE__ */ unavailableHook(
  "react-native-keyboard-controller.useFocusedInputHandler",
  () => undefined,
);
export const useGenericKeyboardHandler = /* @__PURE__ */ unavailableHook(
  "react-native-keyboard-controller.useGenericKeyboardHandler",
  () => undefined,
);
export const useKeyboardAnimation = /* @__PURE__ */ unavailableHook(
  "react-native-keyboard-controller.useKeyboardAnimation",
  () => ({ progress: { setValue() {} }, height: { setValue() {} } }),
);
export const useKeyboardContext = /* @__PURE__ */ unavailableHook(
  "react-native-keyboard-controller.useKeyboardContext",
  () => ({
    enabled: false,
    animated: { height: 0, progress: 0 },
    reanimated: { height: { value: 0 }, progress: { value: 0 } },
    setEnabled() {},
  }),
);
export const useKeyboardController = /* @__PURE__ */ unavailableHook(
  "react-native-keyboard-controller.useKeyboardController",
  () => ({ isEnabled: false, enabled: false, setEnabled() {} }),
);
export const useKeyboardHandler = /* @__PURE__ */ unavailableHook(
  "react-native-keyboard-controller.useKeyboardHandler",
  () => undefined,
);
export const useKeyboardState = /* @__PURE__ */ unavailableHook(
  "react-native-keyboard-controller.useKeyboardState",
  () => ({ height: 0, progress: 0, isVisible: false, duration: 0, timestamp: 0 }),
);
export const useReanimatedFocusedInput = /* @__PURE__ */ unavailableHook(
  "react-native-keyboard-controller.useReanimatedFocusedInput",
  () => ({ input: { value: null }, update: async () => {} }),
);
export const useReanimatedKeyboardAnimation = /* @__PURE__ */ unavailableHook(
  "react-native-keyboard-controller.useReanimatedKeyboardAnimation",
  () => ({ progress: { value: 0 }, height: { value: 0 } }),
);
export const useResizeMode = /* @__PURE__ */ unavailableHook(
  "react-native-keyboard-controller.useResizeMode",
  () => undefined,
);
export const useWindowDimensions = /* @__PURE__ */ unavailableHook(
  "react-native-keyboard-controller.useWindowDimensions",
  () => ({ width: 0, height: 0 }),
);
