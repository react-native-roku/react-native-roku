import { createElement, useMemo, useRef, type ReactNode } from "react";
import { degraded, warnOnce } from "../host/degrade";
import { RokuHostError } from "../scene/sceneGraph.types";
import { ActivityIndicator } from "./activityIndicator";
import {
  Text,
  TextAncestor,
  View,
  type NativeElementProps,
  type NativeRemotePressHandlers,
} from "./primitives";
import { TouchableOpacity } from "./touchables";

/**
 * React Native APIs that belong to another platform (Android, iOS) or to React
 * Native's own internals. Cross-platform code imports them and usually calls
 * them behind `Platform.OS` checks, so every one of them imports on Roku, and
 * using one does not crash the app (docs/failure-policy.md, Rule 1).
 *
 * There are three tiers. Where Roku has an equivalent, the API maps to it
 * (`TouchableNativeFeedback` acts as `TouchableOpacity`). Otherwise it does
 * what React Native itself does on a platform that lacks the API (a component
 * draws nothing or its children, a module resolves its "not available" answer)
 * and says so once in development with `C32_PLATFORM_API`. Only an API whose
 * made-up answer would make the app act wrongly still throws.
 */
export const PLATFORM_API_ERROR = "C32_PLATFORM_API";

/** The one development warning for an API, with what to use on Roku. */
function notOnRoku(name: string, advice: string): void {
  degraded(
    PLATFORM_API_ERROR,
    `${name} is not available on Roku, so it does what React Native does on a platform without it. ${advice} Guard calls with Platform.OS.`,
    `${PLATFORM_API_ERROR}:${name}`,
  );
}

function warnFallbackCallback(): void {
  warnOnce(
    "platform-fallback-callback",
    "C32_PLATFORM_CALLBACK",
    "An optional platform callback failed. Later fallback replies remain available.",
  );
}

function notifyFallbackCallback<T>(callback: ((value: T) => void) | undefined, value: T): void {
  if (!callback) return;
  try {
    void Promise.resolve(callback(value)).catch(warnFallbackCallback);
  } catch {
    warnFallbackCallback();
  }
}

/** A made-up answer would make the app act wrongly, so using this still throws. */
function unavailable(name: string, advice: string): never {
  throw new RokuHostError(
    PLATFORM_API_ERROR,
    `${name} is not available on Roku. ${advice} Guard calls with Platform.OS.`,
  );
}

type Failing = (...args: never[]) => never;

const PERMISSIONS = Object.freeze({
  READ_CALENDAR: "android.permission.READ_CALENDAR",
  WRITE_CALENDAR: "android.permission.WRITE_CALENDAR",
  CAMERA: "android.permission.CAMERA",
  READ_CONTACTS: "android.permission.READ_CONTACTS",
  WRITE_CONTACTS: "android.permission.WRITE_CONTACTS",
  GET_ACCOUNTS: "android.permission.GET_ACCOUNTS",
  ACCESS_FINE_LOCATION: "android.permission.ACCESS_FINE_LOCATION",
  ACCESS_COARSE_LOCATION: "android.permission.ACCESS_COARSE_LOCATION",
  ACCESS_BACKGROUND_LOCATION: "android.permission.ACCESS_BACKGROUND_LOCATION",
  RECORD_AUDIO: "android.permission.RECORD_AUDIO",
  READ_PHONE_STATE: "android.permission.READ_PHONE_STATE",
  CALL_PHONE: "android.permission.CALL_PHONE",
  READ_CALL_LOG: "android.permission.READ_CALL_LOG",
  WRITE_CALL_LOG: "android.permission.WRITE_CALL_LOG",
  ADD_VOICEMAIL: "com.android.voicemail.permission.ADD_VOICEMAIL",
  READ_VOICEMAIL: "com.android.voicemail.permission.READ_VOICEMAIL",
  WRITE_VOICEMAIL: "com.android.voicemail.permission.WRITE_VOICEMAIL",
  USE_SIP: "android.permission.USE_SIP",
  PROCESS_OUTGOING_CALLS: "android.permission.PROCESS_OUTGOING_CALLS",
  BODY_SENSORS: "android.permission.BODY_SENSORS",
  BODY_SENSORS_BACKGROUND: "android.permission.BODY_SENSORS_BACKGROUND",
  SEND_SMS: "android.permission.SEND_SMS",
  RECEIVE_SMS: "android.permission.RECEIVE_SMS",
  READ_SMS: "android.permission.READ_SMS",
  RECEIVE_WAP_PUSH: "android.permission.RECEIVE_WAP_PUSH",
  RECEIVE_MMS: "android.permission.RECEIVE_MMS",
  READ_EXTERNAL_STORAGE: "android.permission.READ_EXTERNAL_STORAGE",
  READ_MEDIA_IMAGES: "android.permission.READ_MEDIA_IMAGES",
  READ_MEDIA_VIDEO: "android.permission.READ_MEDIA_VIDEO",
  READ_MEDIA_AUDIO: "android.permission.READ_MEDIA_AUDIO",
  READ_MEDIA_VISUAL_USER_SELECTED: "android.permission.READ_MEDIA_VISUAL_USER_SELECTED",
  WRITE_EXTERNAL_STORAGE: "android.permission.WRITE_EXTERNAL_STORAGE",
  BLUETOOTH_CONNECT: "android.permission.BLUETOOTH_CONNECT",
  BLUETOOTH_SCAN: "android.permission.BLUETOOTH_SCAN",
  BLUETOOTH_ADVERTISE: "android.permission.BLUETOOTH_ADVERTISE",
  ACCESS_MEDIA_LOCATION: "android.permission.ACCESS_MEDIA_LOCATION",
  ACCEPT_HANDOVER: "android.permission.ACCEPT_HANDOVER",
  ACTIVITY_RECOGNITION: "android.permission.ACTIVITY_RECOGNITION",
  ANSWER_PHONE_CALLS: "android.permission.ANSWER_PHONE_CALLS",
  READ_PHONE_NUMBERS: "android.permission.READ_PHONE_NUMBERS",
  UWB_RANGING: "android.permission.UWB_RANGING",
  POST_NOTIFICATIONS: "android.permission.POST_NOTIFICATIONS",
  NEARBY_WIFI_DEVICES: "android.permission.NEARBY_WIFI_DEVICES",
  ACCESS_LOCAL_NETWORK: "android.permission.ACCESS_LOCAL_NETWORK",
});

const none = { alert: false, badge: false, sound: false } as const;

/**
 * React Native's PermissionsAndroid on a platform that is not Android (see
 * Libraries/PermissionsAndroid/PermissionsAndroid.js): `check` resolves false,
 * `request` resolves "denied", `requestMultiple` resolves `{}`; each also warns.
 */
export const PermissionsAndroid = Object.freeze({
  PERMISSIONS,
  RESULTS: Object.freeze({
    DENIED: "denied",
    GRANTED: "granted",
    NEVER_ASK_AGAIN: "never_ask_again",
  } as const),
  check: (_permission?: string): Promise<boolean> => {
    notOnRoku("PermissionsAndroid", "Roku has no runtime permissions, so nothing is granted.");
    return Promise.resolve(false);
  },
  checkPermission: (_permission?: string): Promise<boolean> => {
    notOnRoku("PermissionsAndroid", "Roku has no runtime permissions, so nothing is granted.");
    return Promise.resolve(false);
  },
  request: (_permission?: string, _rationale?: unknown): Promise<"denied"> => {
    notOnRoku("PermissionsAndroid", "Roku has no runtime permissions, so every request is denied.");
    return Promise.resolve("denied");
  },
  requestPermission: (_permission?: string, _rationale?: unknown): Promise<boolean> => {
    notOnRoku("PermissionsAndroid", "Roku has no runtime permissions, so every request is denied.");
    return Promise.resolve(false);
  },
  requestMultiple: (_permissions?: readonly string[]): Promise<Record<string, never>> => {
    notOnRoku("PermissionsAndroid", "Roku has no runtime permissions, so every request is denied.");
    return Promise.resolve({});
  },
});

/** React Native's ToastAndroid on iOS warns once that it is not supported and shows nothing. */
const toast = (..._args: unknown[]): void =>
  notOnRoku("ToastAndroid", "No toast is shown; show the message with Alert or draw it yourself.");
export const ToastAndroid = Object.freeze({
  SHORT: 0,
  LONG: 1,
  TOP: 49,
  BOTTOM: 81,
  CENTER: 17,
  show: toast,
  showWithGravity: toast,
  showWithGravityAndOffset: toast,
});

const sheet = (..._args: unknown[]): void =>
  notOnRoku(
    "ActionSheetIOS",
    "No sheet is shown, and no option is chosen. Build the choices with Modal and Pressable.",
  );
/** On Android ActionSheetIOS has no native module, so a call can only do nothing. */
export const ActionSheetIOS = Object.freeze({
  dismissActionSheet: sheet,
  showActionSheetWithOptions: sheet,
  showShareActionSheetWithOptions: sheet,
});

/**
 * React Native's Settings on Android (Libraries/Settings/Settings.js):
 * `get` gives null, `set` and `clearWatch` do nothing, `watchKeys` gives -1.
 */
export const Settings = Object.freeze({
  get: (_key?: string): null => (
    notOnRoku("Settings", "Use AsyncStorage for settings that must survive a restart."),
    null
  ),
  set: (_settings?: object): void =>
    notOnRoku("Settings", "Use AsyncStorage for settings that must survive a restart."),
  watchKeys: (_keys?: unknown, _callback?: unknown): number => (
    notOnRoku("Settings", "Use AsyncStorage for settings that must survive a restart."),
    -1
  ),
  clearWatch: (_watchId?: number): void =>
    notOnRoku("Settings", "Use AsyncStorage for settings that must survive a restart."),
});

/**
 * Roku has no clipboard: nothing was ever copied, and a copy is dropped.
 * @deprecated Use a separate clipboard module in shared code.
 */
export const Clipboard = Object.freeze({
  getString: (): Promise<string> => {
    notOnRoku("Clipboard", "Roku has no clipboard, so it is always empty.");
    return Promise.resolve("");
  },
  setString: (_content?: string): void =>
    notOnRoku("Clipboard", "Roku has no clipboard, so the text is not copied."),
});

/**
 * React Native's internal RCTNetworking. Nothing an app does depends on its
 * listeners, aborts or cookies; sending a request through it would never
 * answer, so `sendRequest` still throws. Use fetch.
 */
export const Networking = Object.freeze({
  abortRequest: (_requestId?: number): void =>
    notOnRoku("Networking", "It is internal to React Native; use fetch."),
  addListener: (_event?: string, _callback?: unknown) => {
    notOnRoku("Networking", "It is internal to React Native; use fetch.");
    return { remove: () => undefined };
  },
  clearCookies: (callback?: (cleared: boolean) => void): void => {
    notOnRoku("Networking", "Roku keeps no cookies; use fetch.");
    notifyFallbackCallback(callback, false);
  },
  sendRequest: ((..._args: unknown[]) =>
    unavailable("Networking.sendRequest", "It is internal to React Native; use fetch.")) as Failing,
});

/** Removed from React Native's public types in 0.88. Its mixin is an empty one, and nothing is drawn for debugging. */
export const Touchable = Object.freeze({
  get Mixin(): Readonly<Record<string, never>> {
    notOnRoku("Touchable", "Touchable.Mixin was removed from React Native; use Pressable.");
    return Object.freeze({});
  },
  renderDebugView: (_options?: unknown): null => null,
});

/**
 * DrawerLayoutAndroid on iOS is React Native's UnimplementedView: it draws its
 * children in a plain View and no drawer. A Roku drawer is a follow-up.
 */
type PlatformFallbackPressProps = NativeRemotePressHandlers &
  Pick<NativeElementProps, "focusable" | "nativeID">;
export function DrawerLayoutAndroid({
  children,
  style,
  ...press
}: PlatformFallbackPressProps & { readonly children?: ReactNode; readonly style?: object }) {
  notOnRoku(
    "DrawerLayoutAndroid",
    "The drawer is not drawn; its children are. Build a drawer with View, Pressable and TVFocusGuideView.",
  );
  return createElement(View, { ...press, style: style as never }, children);
}
DrawerLayoutAndroid.displayName = "DrawerLayoutAndroid";

/**
 * An indeterminate bar is a spinner on Roku; a determinate one, which has
 * nothing to draw it with, shows nothing (React Native draws nothing for it
 * where it is not Android).
 */
export function ProgressBarAndroid({
  indeterminate,
  color,
  style,
  ...press
}: PlatformFallbackPressProps & {
  readonly indeterminate?: boolean;
  readonly color?: string;
  readonly style?: object;
}) {
  notOnRoku(
    "ProgressBarAndroid",
    "It is drawn as an ActivityIndicator when indeterminate and not at all otherwise; use ActivityIndicator.",
  );
  return indeterminate === false
    ? null
    : createElement(ActivityIndicator, { ...press, color, style: style as never });
}
ProgressBarAndroid.displayName = "ProgressBarAndroid";

/**
 * Tier 1: acts as TouchableOpacity, the closest Roku feedback, instead of the
 * Android ripple. `background` and `useForeground` only choose the ripple, so
 * they are dropped. The statics return what React Native's Android returns, so
 * `background={TouchableNativeFeedback.Ripple(...)}` keeps working.
 */
function TouchableNativeFeedbackComponent(props: Record<string, unknown>) {
  const { background: _background, useForeground: _foreground, ...rest } = props;
  notOnRoku(
    "TouchableNativeFeedback",
    "It is drawn as a TouchableOpacity (focus dims it) without the ripple.",
  );
  return createElement(TouchableOpacity, rest as never);
}
export const TouchableNativeFeedback = Object.assign(TouchableNativeFeedbackComponent, {
  displayName: "TouchableNativeFeedback",
  SelectableBackground: (_rippleRadius?: number | null) => ({
    type: "ThemeAttrAndroid",
    attribute: "selectableItemBackground",
  }),
  SelectableBackgroundBorderless: (_rippleRadius?: number | null) => ({
    type: "ThemeAttrAndroid",
    attribute: "selectableItemBackgroundBorderless",
  }),
  Ripple: (color: string, borderless: boolean, rippleRadius?: number | null) => ({
    type: "RippleAndroid",
    color,
    borderless,
    rippleRadius,
  }),
  canUseNativeForeground: (): boolean => false,
});

/**
 * Roku shows its own full-screen keyboard dialog for TextInput.
 * @deprecated In React Native 0.88.
 */
export function InputAccessoryView(_props: {
  readonly children?: ReactNode;
  readonly nativeID?: string;
}): null {
  notOnRoku(
    "InputAccessoryView",
    "Nothing is drawn; Roku shows its own keyboard dialog for TextInput.",
  );
  return null;
}
InputAccessoryView.displayName = "InputAccessoryView";

const pushAdvice = "Roku channels have no push notifications, so nothing is delivered.";
const push = (..._args: unknown[]): void => notOnRoku("PushNotificationIOS", pushAdvice);
const answer =
  <T>(value: () => T) =>
  (callback?: (value: T) => void): void => {
    notOnRoku("PushNotificationIOS", pushAdvice);
    if (callback) notifyFallbackCallback(callback, value());
  };
/** A notification nobody delivered: every accessor is empty. */
class PushNotificationIOSNotification {
  constructor(_notification?: object) {}
  finish(_fetchResult?: string): void {}
  getAlert = (): null => null;
  getBadgeCount = (): null => null;
  getCategory = (): null => null;
  getContentAvailable = (): null => null;
  getData = (): Record<string, never> => ({});
  getMessage = (): null => null;
  getSound = (): null => null;
  getThreadID = (): null => null;
}
export const PushNotificationIOS = Object.assign(PushNotificationIOSNotification, {
  FetchResult: Object.freeze({
    NewData: "UIBackgroundFetchResultNewData",
    NoData: "UIBackgroundFetchResultNoData",
    ResultFailed: "UIBackgroundFetchResultFailed",
  } as const),
  abandonPermissions: push,
  addEventListener: push,
  cancelAllLocalNotifications: push,
  cancelLocalNotifications: push,
  checkPermissions: answer(() => none),
  getApplicationIconBadgeNumber: answer(() => 0),
  getAuthorizationStatus: answer(() => 0),
  getDeliveredNotifications: answer<unknown[]>(() => []),
  getInitialNotification: (): Promise<null> => {
    notOnRoku("PushNotificationIOS", pushAdvice);
    return Promise.resolve(null);
  },
  getScheduledLocalNotifications: answer<unknown[]>(() => []),
  presentLocalNotification: push,
  removeAllDeliveredNotifications: push,
  removeDeliveredNotifications: push,
  removeEventListener: push,
  requestPermissions: (_permissions?: object): Promise<typeof none> => {
    notOnRoku("PushNotificationIOS", pushAdvice);
    return Promise.resolve(none);
  },
  scheduleLocalNotification: push,
  setApplicationIconBadgeNumber: push,
});

/**
 * Dynamic colors are an iOS feature. Roku draws the `light` color, the one a
 * platform without dynamic colors would use when the scheme is not known.
 */
export function DynamicColorIOS(tuple?: { light: unknown; dark: unknown }): unknown {
  degraded(
    "C05_PLATFORM_COLOR",
    "DynamicColorIOS is not available on Roku; its light color is used.",
    "C05_PLATFORM_COLOR:DynamicColorIOS",
  );
  return tuple?.light;
}

/** What React Native's internal pressability hook takes. */
export interface PressabilityConfig {
  disabled?: boolean | null;
  onBlur?: ((event: unknown) => void) | null;
  onFocus?: ((event: unknown) => void) | null;
  onLongPress?: ((event: unknown) => void) | null;
  onPress?: ((event: unknown) => void) | null;
  onPressIn?: ((event: unknown) => void) | null;
  onPressOut?: ((event: unknown) => void) | null;
  [key: string]: unknown;
}
export interface PressabilityEventHandlers {
  onBlur: (event: unknown) => void;
  onFocus: (event: unknown) => void;
  onClick: (event: unknown) => void;
  onResponderGrant: (event: unknown) => boolean | void;
  onResponderMove: (event: unknown) => void;
  onResponderRelease: (event: unknown) => void;
  onResponderTerminate: (event: unknown) => void;
  onResponderTerminationRequest: () => boolean;
  onStartShouldSetResponder: () => boolean;
}

/**
 * The internal hook behind Pressable (tamagui calls it). Its handlers call the
 * config's callbacks (`onFocus`, `onBlur`, `onPressIn`, `onPress`, `onPressOut`)
 * when they are called, but a Roku View is never sent touches or clicks, so on
 * its own the hook leaves a View unpressable. Say so once and point to Pressable,
 * which Roku does activate with the remote's select key.
 */
export function usePressability(config?: PressabilityConfig | null): PressabilityEventHandlers {
  notOnRoku(
    "usePressability",
    "It is internal to React Native: its handlers call the press callbacks, but a View is not pressed on Roku. Use Pressable.",
  );
  const latest = useRef(config);
  latest.current = config;
  return useMemo(() => {
    const call =
      (name: "onBlur" | "onFocus" | "onPressIn" | "onPress" | "onPressOut" | "onLongPress") =>
      (event: unknown) => {
        const current = latest.current;
        if (current && !(name !== "onBlur" && name !== "onFocus" && current.disabled))
          current[name]?.(event);
      };
    const press = call("onPress");
    return {
      onBlur: call("onBlur"),
      onFocus: call("onFocus"),
      onClick: (event) => {
        call("onPressIn")(event);
        press(event);
        call("onPressOut")(event);
      },
      onResponderGrant: (event) => {
        call("onPressIn")(event);
      },
      onResponderMove: () => {},
      onResponderRelease: (event) => {
        press(event);
        call("onPressOut")(event);
      },
      onResponderTerminate: call("onPressOut"),
      onResponderTerminationRequest: () => true,
      onStartShouldSetResponder: () => !latest.current?.disabled,
    };
  }, []);
}

/** `unstable_NativeView` and `unstable_NativeText` are React Native's own host components, which View and Text wrap. */
export const unstable_NativeView = View;
export const unstable_NativeText = Text;
/** Whether the Text being drawn is inside another Text; the same context Text provides. */
export const unstable_TextAncestorContext = TextAncestor;

/** Experimental virtualized containers: their children are drawn in a View; use FlatList for long content. */
const container = (name: string, direction: "column" | "row") => {
  const component = (props: { readonly children?: ReactNode; readonly style?: object }) => {
    notOnRoku(
      name,
      "It is experimental in React Native; its children are drawn in a View. Use FlatList for long content.",
    );
    return createElement(
      View,
      { style: [{ flexDirection: direction }, props.style] as never },
      props.children,
    );
  };
  Object.defineProperty(component, "displayName", { value: name });
  return component;
};
export const unstable_VirtualView = container("unstable_VirtualView", "column");
export const unstable_VirtualColumn = container("unstable_VirtualColumn", "column");
export const unstable_VirtualRow = container("unstable_VirtualRow", "row");

const internal = (use: string) => `It is unstable and internal to React Native. ${use}`;
export const unstable_VirtualColumnGenerator = Object.freeze({
  initial: Object.freeze({ itemCount: 0 }),
  next: ((..._args: never[]) =>
    unavailable("unstable_VirtualColumnGenerator.next", internal("Use FlatList."))) as Failing,
});
/** A read-only view of an array-like, with `at` and `size`. */
export class unstable_VirtualArray {
  readonly #items: ArrayLike<unknown>;
  constructor(input: ArrayLike<unknown> = []) {
    this.#items = input;
  }
  at(index: number): unknown {
    return this.#items[index];
  }
  get size(): number {
    return this.#items.length;
  }
}
export const unstable_createVirtualCollectionView: Failing = (): never =>
  unavailable("unstable_createVirtualCollectionView", internal("Use FlatList."));
/** No scroll parent is found: React Native gives null when a node has none. */
export const unstable_getScrollParent = (_node?: unknown): null => {
  notOnRoku("unstable_getScrollParent", internal("Keep a ref to the ScrollView."));
  return null;
};
