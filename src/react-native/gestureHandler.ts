import {
  Fragment,
  createElement,
  forwardRef,
  useImperativeHandle,
  type ComponentType,
  type ReactElement,
  type ReactNode,
} from "react";
import type { NativeViewHandle } from "./nativeViewHandle";
import { Pressable, View, type NativeElementProps } from "./primitives";
import { degraded } from "../host/degrade";

// A TV remote has no touch surface, so a touch gesture never starts. The
// gesture handlers here keep an app's component tree working: they render
// their child and never call the gesture callbacks. Buttons are Pressables, so
// they respond to Select. Anything else the library offers is not provided, and
// importing it fails the build.

export const State = Object.freeze({
  UNDETERMINED: 0,
  FAILED: 1,
  BEGAN: 2,
  CANCELLED: 3,
  ACTIVE: 4,
  END: 5,
} as const);
export const Directions = Object.freeze({
  RIGHT: 1,
  LEFT: 2,
  UP: 4,
  DOWN: 8,
} as const);
export const PointerType = Object.freeze({
  TOUCH: 0,
  STYLUS: 1,
  MOUSE: 2,
  KEY: 3,
  OTHER: 4,
} as const);
export const MouseButton = Object.freeze({
  LEFT: 1,
  RIGHT: 2,
  MIDDLE: 4,
  BUTTON_4: 8,
  BUTTON_5: 16,
} as const);

const rootViewStyle = { flex: 1 };

/** A View that fills the viewport when the caller omits its style. */
export const GestureHandlerRootView = forwardRef<NativeViewHandle, NativeElementProps>(
  function GestureHandlerRootView({ style, ...props }, ref) {
    return createElement(View, { ...props, style: style ?? rootViewStyle, ref });
  },
);
GestureHandlerRootView.displayName = "RokuGestureHandlerRootView";

/** Wrap a root component in a `GestureHandlerRootView` that fills the screen. */
export function gestureHandlerRootHOC<Props extends object>(
  Component: ComponentType<Props>,
  containerStyle?: NativeElementProps["style"],
): ComponentType<Props> {
  function Wrapped(props: Props) {
    return createElement(
      GestureHandlerRootView,
      { style: containerStyle },
      createElement(Component, props),
    );
  }
  Wrapped.displayName = `gestureHandlerRootHOC(${Component.displayName ?? Component.name})`;
  return Wrapped;
}

interface HandlerProps {
  readonly children?: ReactNode;
  readonly enabled?: boolean;
  readonly [callback: `on${string}`]: unknown;
}
const warnTouchGesture = () =>
  degraded(
    "C32_PLATFORM_API",
    "Touch gestures are unavailable on Roku. Gesture handlers still render their children.",
    "C32_PLATFORM_API:GestureHandler",
  );

const handler = (name: string) => {
  const Handler = ({ children, enabled = true }: HandlerProps) => {
    if (enabled) warnTouchGesture();
    return createElement(Fragment, null, children);
  };
  Handler.displayName = `Roku${name}`;
  return Handler;
};
export const PanGestureHandler = handler("PanGestureHandler");
export const TapGestureHandler = handler("TapGestureHandler");
export const LongPressGestureHandler = handler("LongPressGestureHandler");
export const FlingGestureHandler = handler("FlingGestureHandler");
export const PinchGestureHandler = handler("PinchGestureHandler");
export const RotationGestureHandler = handler("RotationGestureHandler");
export const ForceTouchGestureHandler = handler("ForceTouchGestureHandler");
export const NativeViewGestureHandler = handler("NativeViewGestureHandler");

/** A gesture description. It records nothing, because it can never fire. */
export interface Gesture {
  [method: string]: (...args: unknown[]) => Gesture;
}
const gesture = (): Gesture =>
  new Proxy({} as Gesture, {
    // `then` and friends must be absent, or awaiting a gesture would never settle.
    get: (_target, name) =>
      typeof name === "symbol" || name === "then" || name === "toJSON" || name === "$$typeof"
        ? undefined
        : () => gesture(),
  });
const builders = {
  Pan: gesture,
  Tap: gesture,
  LongPress: gesture,
  Fling: gesture,
  Pinch: gesture,
  Rotation: gesture,
  ForceTouch: gesture,
  Native: gesture,
  Manual: gesture,
  Hover: gesture,
  Race: (..._gestures: Gesture[]) => gesture(),
  Simultaneous: (..._gestures: Gesture[]) => gesture(),
  Exclusive: (..._gestures: Gesture[]) => gesture(),
};
export const Gesture = Object.freeze(builders);

export function GestureDetector({
  children,
  gesture,
}: {
  readonly gesture?: Gesture;
  readonly children?: ReactNode;
}): ReactElement {
  if (gesture) warnTouchGesture();
  return createElement(Fragment, null, children);
}

/** Buttons respond to Select. The touch ripple options do not apply. */
interface ButtonProps extends NativeElementProps {
  readonly enabled?: boolean;
  readonly onPress?: () => void;
  readonly onLongPress?: () => void;
}
const button = (name: string) => {
  const Button = forwardRef<NativeViewHandle, ButtonProps>(function Button(
    { enabled = true, ...props },
    ref,
  ) {
    return createElement(Pressable, { ...props, ref, disabled: !enabled });
  });
  Button.displayName = `Roku${name}`;
  return Button;
};
export const BaseButton = button("BaseButton");
export const RectButton = button("RectButton");
export const BorderlessButton = button("BorderlessButton");

export const HoverGestureHandler = handler("HoverGestureHandler");

/** react-native-gesture-handler's drop-in components are React Native's own on Roku. */
export { ScrollView } from "./scrollView";
export { FlatList } from "./flatList";
export { Switch } from "./switch";
export { TextInput } from "./textInput";
export { TouchableHighlight, TouchableOpacity, TouchableWithoutFeedback } from "./touchables";

/** Wraps a component for gestures; with no touch on Roku it is the component. */
export function createNativeWrapper<Props>(component: ComponentType<Props>): ComponentType<Props> {
  return component;
}

interface ContainerProps {
  readonly children?: ReactNode;
  readonly [prop: string]: unknown;
}
/** A remote cannot swipe: the row renders without its swipe actions, with one development warning. */
export { Swipeable } from "./gestureHandlerSwipeable";
/** A drawer that cannot be swiped open: only the main content renders. */
export const DrawerLayout = forwardRef<{ openDrawer(): void; closeDrawer(): void }, ContainerProps>(
  function DrawerLayout({ children }, ref) {
    useImperativeHandle(ref, () => ({ openDrawer() {}, closeDrawer() {} }));
    return createElement(Fragment, null, children as ReactNode);
  },
);

export * from "../compatibility/gestureHandler";
