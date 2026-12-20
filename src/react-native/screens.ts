import { noteTransitionOptions } from "../navigation/stackOptions";
import { degraded, warnOnce } from "../host/degrade";
import {
  Children,
  createContext,
  createElement,
  forwardRef,
  isValidElement,
  useEffect,
  useReducer,
  useRef,
  type ReactNode,
} from "react";
import { Animated } from "../animation/legacyAnimated";
import { BackHandler } from "./environment";
import type { NativeViewHandle } from "./nativeViewHandle";
import { View, type NativeElementProps as ViewProps } from "./primitives";
import type { NativeStyle } from "./styleSheet";

// react-native-screens detaches inactive screens from the native view tree and
// animates native stack transitions. A Roku has neither a native navigation
// controller nor transitions, so a screen here is a plain View: an inactive
// screen gets `display: "none"`, which hides it and removes it from remote
// focus (its controls stay mounted and keep their state), and everything that
// only configures native chrome or transitions is accepted and ignored.

let enabled = true,
  freeze = false;
/** Turn the screen container behavior on or off. Components that check
 * `screensEnabled()` fall back to plain Views when it is false. */
export function enableScreens(shouldEnableScreens = true): void {
  enabled = shouldEnableScreens;
}
export function screensEnabled(): boolean {
  return enabled;
}
/** Freezing inactive screens is a memory optimization that this package does
 * not implement; the flag is kept so `freezeEnabled()` answers consistently. */
export function enableFreeze(shouldEnableFreeze = true): void {
  freeze = shouldEnableFreeze;
}
export function freezeEnabled(): boolean {
  return freeze;
}

type ActivityState = 0 | 1 | 2;
/** An `Animated` value or interpolation, as React Navigation's card stack
 * passes to hide a card once the card above it has finished opening. */
interface AnimatedActivity {
  __getValue(): number;
}
export interface ScreenProps extends ViewProps {
  readonly children?: ReactNode;
  readonly style?: NativeStyle;
  /** 0 is inactive (hidden), 1 is transitioning and 2 is active. */
  readonly activityState?: ActivityState | AnimatedActivity;
  /** The older form of `activityState`. */
  readonly active?: 0 | 1 | boolean | AnimatedActivity;
  /** Whether the native screen may be detached. Accepted and ignored: an
   * inactive screen is always hidden. */
  readonly enabled?: boolean;
  readonly onAppear?: (event: unknown) => void;
  readonly onWillAppear?: (event: unknown) => void;
  readonly onDisappear?: (event: unknown) => void;
  readonly onWillDisappear?: (event: unknown) => void;
  /** Native gestures and transitions do not exist on a Roku: these are
   * accepted so shared navigation code type-checks, and never fire. */
  readonly onDismissed?: (event: unknown) => void;
  readonly onNativeDismissed?: (event: unknown) => void;
  readonly stackAnimation?: string;
  readonly stackPresentation?: string;
  readonly gestureEnabled?: boolean;
  readonly freezeOnBlur?: boolean;
  /** Bottom tabs and stacks tell the native screen when to freeze its content. */
  readonly shouldFreeze?: boolean;
  /** The native header; a Roku draws none, so it is ignored. */
  readonly headerConfig?: unknown;
}

const numeric = (value: unknown): number | undefined =>
  typeof value === "number" || typeof value === "boolean"
    ? Number(value)
    : value && typeof (value as AnimatedActivity).__getValue === "function"
      ? Number((value as AnimatedActivity).__getValue())
      : undefined;

/** True while the screen may show: no activity state means active. React
 * Navigation passes `enabled: false` for tab and card screens that stay
 * attached, and still marks the inactive ones. A TV has nothing else that would
 * keep an inactive screen out of the way or out of remote focus, so those are
 * hidden too. */
function isActive({ activityState, active }: ScreenProps): boolean {
  const state = numeric(activityState) ?? numeric(active);
  return state === undefined ? true : state > 0;
}

const ANIMATED_STATE_POLL_MS = 50;

const warnScreenObserver = () =>
  warnOnce(
    "screen-observer",
    "C07_SCREEN_CALLBACK",
    "A screen visibility callback failed. The screen and later visibility notifications remain active.",
  );

function notifyScreenObserver(callback: ((event: unknown) => void) | undefined, event: unknown) {
  if (!callback) return;
  try {
    void Promise.resolve(callback(event)).catch(warnScreenObserver);
  } catch {
    warnScreenObserver();
  }
}

export const Screen = forwardRef<NativeViewHandle, ScreenProps>(function Screen(props, ref) {
  const {
    children,
    style,
    activityState: _state,
    active: _active,
    enabled: _enabled,
    onAppear,
    onWillAppear,
    onDisappear,
    onWillDisappear,
    onDismissed: _dismissed,
    onNativeDismissed: _nativeDismissed,
    stackAnimation: _animation,
    stackPresentation: _presentation,
    gestureEnabled: _gesture,
    freezeOnBlur: _freeze,
    shouldFreeze: _shouldFreeze,
    headerConfig: _header,
    ...rest
  } = props;
  noteTransitionOptions({
    gestureEnabled: _gesture,
    animation: _animation,
    presentation: _presentation,
  });
  const visible = isActive(props),
    animated = props.activityState ?? props.active,
    [, refresh] = useReducer((count: number) => count + 1, 0),
    previous = useRef<boolean | null>(null),
    latest = useRef(props),
    shown = useRef(visible),
    callbacks = useRef({ onAppear, onWillAppear, onDisappear, onWillDisappear });
  latest.current = props;
  shown.current = visible;
  callbacks.current = { onAppear, onWillAppear, onDisappear, onWillDisappear };
  // An animated activity state (the JavaScript stack interpolates its card
  // progress) changes without a render. Listen to it, in both directions, and
  // render when the screen should appear or disappear.
  useEffect(() => {
    if (!animated || typeof animated !== "object") return;
    const check = () => {
      if (isActive(latest.current) !== shown.current) refresh();
    };
    const source = animated as {
      addListener?: (callback: () => void) => string;
      removeListener?: (id: string) => void;
    };
    if (typeof source.addListener === "function") {
      const id = source.addListener(check);
      return () => source.removeListener?.(id);
    }
    // A value without listeners is looked at again until the screen unmounts.
    const timer = setInterval(check, ANIMATED_STATE_POLL_MS);
    return () => clearInterval(timer);
  }, [animated]);
  useEffect(() => {
    if (previous.current === visible) return;
    // The first render of an active screen announces its appearance, as the
    // native screen does when it is first attached.
    if (previous.current === null && !visible) {
      previous.current = visible;
      return;
    }
    previous.current = visible;
    const { onAppear, onWillAppear, onDisappear, onWillDisappear } = callbacks.current;
    const event = { nativeEvent: { target: undefined } };
    if (visible) {
      notifyScreenObserver(onWillAppear, event);
      notifyScreenObserver(onAppear, event);
    } else {
      notifyScreenObserver(onWillDisappear, event);
      notifyScreenObserver(onDisappear, event);
    }
  }, [visible]);
  return createElement(
    View,
    { ...rest, ref, style: [style, visible ? null : { display: "none" }] },
    children,
  );
});
Screen.displayName = "RokuScreen";
export const InnerScreen = Screen;
export const ScreenContext = createContext(Screen);

export const ScreenContainer = forwardRef<
  NativeViewHandle,
  ViewProps & { enabled?: boolean; hasTwoStates?: boolean }
>(function ScreenContainer({ enabled: _enabled, hasTwoStates: _twoStates, ...rest }, ref) {
  return createElement(View, { ...rest, ref });
});
ScreenContainer.displayName = "RokuScreenContainer";

/** Shows its last child and hides the others, like a native navigation stack
 * whose top screen covers the rest. Every child keeps the same wrapper, so a
 * screen that is covered or uncovered stays mounted with its state. */
export const ScreenStack = forwardRef<NativeViewHandle, ViewProps>(function ScreenStack(
  { children, ...rest },
  ref,
) {
  const items = Children.toArray(children).filter(isValidElement);
  return createElement(
    View,
    { ...rest, ref },
    items.map((item, index) =>
      createElement(
        View,
        {
          key: item.key ?? index,
          style: index === items.length - 1 ? { flex: 1 } : { display: "none" },
        },
        item,
      ),
    ),
  );
});
ScreenStack.displayName = "RokuScreenStack";

/** One screen of a `ScreenStack`: the content, without the native header. */
export const ScreenStackItem = forwardRef<NativeViewHandle, ScreenProps>(
  function ScreenStackItem(props, ref) {
    return createElement(Screen, { ...props, ref });
  },
);
ScreenStackItem.displayName = "RokuScreenStackItem";

export const ScreenContentWrapper = forwardRef<NativeViewHandle, ViewProps>(
  function ScreenContentWrapper(props, ref) {
    return createElement(View, { ...props, ref });
  },
);
export const ScreenFooter = ScreenContentWrapper;
/** Shown over the app in the same scene; a Roku has one window. */
export const FullWindowOverlay = ScreenContentWrapper;

// A Roku has no native navigation bar. The navigators' own JavaScript headers
// are the way to show a title, so header configuration renders nothing.
export function ScreenStackHeaderConfig(props: {
  readonly title?: string;
  readonly hidden?: boolean;
  readonly children?: ReactNode;
}): null {
  void props;
  return null;
}
const emptyHeaderPart = (props: { readonly children?: ReactNode }): null => {
  void props;
  return null;
};
export const ScreenStackHeaderSubview = emptyHeaderPart;
export const ScreenStackHeaderLeftView = emptyHeaderPart;
export const ScreenStackHeaderCenterView = emptyHeaderPart;
export const ScreenStackHeaderRightView = emptyHeaderPart;
export const ScreenStackHeaderBackButtonImage = emptyHeaderPart;
export const ScreenStackHeaderSearchBarView = emptyHeaderPart;

/** react-native-screens draws nothing where a platform has no native search bar. */
export function SearchBar(): null {
  degraded(
    "C09_SCREENS_SEARCH_BAR",
    "A native search bar is not available on Roku, so SearchBar draws nothing; build one from TextInput.",
  );
  return null;
}
export const isSearchBarAvailableForCurrentPlatform = false;

/** What the Android system does for Back when no screen handles it: leave the
 * app. Roku's Back handling goes through `BackHandler`. */
export function executeNativeBackPress(): void {
  BackHandler.exitApp();
}

export const compatibilityFlags = Object.freeze({
  isNewBackTitleImplementation: true,
  usesHeaderFlexboxImplementation: true,
});
export const featureFlags = Object.freeze({ experiment: Object.freeze({}) });

const settled = {
  progress: new Animated.Value(1),
  closing: new Animated.Value(0),
  goingForward: new Animated.Value(0),
};
/** A Roku screen has no native transition, so progress is always finished. */
export function useTransitionProgress() {
  return settled;
}

export * from "../compatibility/screens";
