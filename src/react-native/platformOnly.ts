import { RokuHostError } from "../scene/sceneGraph.types";

/**
 * React Native APIs that belong to another platform (Android, iOS) or to React
 * Native's own internals, with no Roku equivalent. Cross-platform code imports
 * them and calls them behind `Platform.OS` checks, so every one of them can be
 * imported on Roku. Using one fails with `C32_PLATFORM_API`: calling a method,
 * reading a member that is not a constant, rendering the component or
 * constructing the class. The message names the API and says what to use on
 * Roku, if anything. Returning a made-up result would hide that the app's
 * Android or iOS behavior did not happen.
 */
export const PLATFORM_API_ERROR = "C32_PLATFORM_API";

function unavailable(name: string, advice: string): never {
  throw new RokuHostError(
    PLATFORM_API_ERROR,
    `${name} is not available on Roku. ${advice} Guard calls with Platform.OS.`,
  );
}

type Failing = (...args: never[]) => never;

/** A frozen object whose methods throw; `constants` are plain values. */
function platformModule<const M extends readonly string[], const C extends object = {}>(
  name: string,
  advice: string,
  methods: M,
  constants?: C,
): Readonly<{ [K in M[number]]: Failing } & C> {
  const entries: Array<[string, unknown]> = methods.map((method) => [
    method,
    (..._args: never[]): never => unavailable(`${name}.${method}`, advice),
  ]);
  return Object.freeze(Object.assign(Object.fromEntries(entries), constants)) as never;
}

/** A component that throws when React renders it; `statics` throw when called. */
function platformComponent<const S extends readonly string[] = readonly []>(
  name: string,
  advice: string,
  statics?: S,
) {
  const component = (_props?: Record<string, unknown>): never => unavailable(name, advice);
  Object.defineProperty(component, "displayName", { value: name });
  for (const member of statics ?? [])
    Object.defineProperty(component, member, {
      value: (..._args: never[]): never => unavailable(`${name}.${member}`, advice),
    });
  return component as typeof component & { readonly [K in S[number]]: Failing };
}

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
});

export const PermissionsAndroid = platformModule(
  "PermissionsAndroid",
  "Roku has no runtime permissions, so there is nothing to ask for.",
  ["check", "checkPermission", "request", "requestMultiple", "requestPermission"],
  {
    PERMISSIONS,
    RESULTS: Object.freeze({
      DENIED: "denied",
      GRANTED: "granted",
      NEVER_ASK_AGAIN: "never_ask_again",
    } as const),
  },
);

export const ToastAndroid = platformModule(
  "ToastAndroid",
  "Show the message with Alert or draw it yourself.",
  ["show", "showWithGravity", "showWithGravityAndOffset"],
  { SHORT: 0, LONG: 1, TOP: 49, BOTTOM: 81, CENTER: 17 },
);

export const ActionSheetIOS = platformModule(
  "ActionSheetIOS",
  "Build the choices with Modal and Pressable.",
  ["dismissActionSheet", "showActionSheetWithOptions", "showShareActionSheetWithOptions"],
);

export const Settings = platformModule(
  "Settings",
  "Use AsyncStorage for settings that must survive a restart.",
  ["clearWatch", "get", "set", "watchKeys"],
);

export const Clipboard = platformModule("Clipboard", "Roku has no clipboard.", [
  "getString",
  "setString",
]);

export const Networking = platformModule(
  "Networking",
  "It is React Native's internal RCTNetworking; use fetch.",
  ["abortRequest", "addListener", "clearCookies", "sendRequest"],
);

/** Removed from React Native's public types in 0.88; its mixin needs Android or iOS touch handling. */
export const Touchable = Object.freeze({
  get Mixin(): never {
    return unavailable("Touchable.Mixin", "Use Pressable.");
  },
  renderDebugView: ((): never =>
    unavailable("Touchable.renderDebugView", "Use Pressable.")) as Failing,
});

export const DrawerLayoutAndroid = platformComponent(
  "DrawerLayoutAndroid",
  "Build the drawer with View, Pressable and TVFocusGuideView.",
);
export const ProgressBarAndroid = platformComponent("ProgressBarAndroid", "Use ActivityIndicator.");
export const TouchableNativeFeedback = platformComponent(
  "TouchableNativeFeedback",
  "Use Pressable or TouchableOpacity.",
  ["Ripple", "SelectableBackground", "SelectableBackgroundBorderless", "canUseNativeForeground"],
);
export const InputAccessoryView = platformComponent(
  "InputAccessoryView",
  "Roku shows its own full-screen keyboard dialog for TextInput.",
);

const pushAdvice = "Roku channels have no push notifications.";
const pushStatics = [
  "abandonPermissions",
  "addEventListener",
  "cancelAllLocalNotifications",
  "cancelLocalNotifications",
  "checkPermissions",
  "getApplicationIconBadgeNumber",
  "getAuthorizationStatus",
  "getDeliveredNotifications",
  "getInitialNotification",
  "getScheduledLocalNotifications",
  "presentLocalNotification",
  "removeAllDeliveredNotifications",
  "removeDeliveredNotifications",
  "removeEventListener",
  "requestPermissions",
  "scheduleLocalNotification",
  "setApplicationIconBadgeNumber",
] as const;
class PushNotificationIOSNotification {
  constructor(_notification?: object) {
    unavailable("PushNotificationIOS", pushAdvice);
  }
  finish(_fetchResult?: string): never {
    return unavailable("PushNotificationIOS.finish", pushAdvice);
  }
  getAlert(): never {
    return unavailable("PushNotificationIOS.getAlert", pushAdvice);
  }
  getBadgeCount(): never {
    return unavailable("PushNotificationIOS.getBadgeCount", pushAdvice);
  }
  getCategory(): never {
    return unavailable("PushNotificationIOS.getCategory", pushAdvice);
  }
  getContentAvailable(): never {
    return unavailable("PushNotificationIOS.getContentAvailable", pushAdvice);
  }
  getData(): never {
    return unavailable("PushNotificationIOS.getData", pushAdvice);
  }
  getMessage(): never {
    return unavailable("PushNotificationIOS.getMessage", pushAdvice);
  }
  getSound(): never {
    return unavailable("PushNotificationIOS.getSound", pushAdvice);
  }
  getThreadID(): never {
    return unavailable("PushNotificationIOS.getThreadID", pushAdvice);
  }
}
export const PushNotificationIOS = Object.assign(
  PushNotificationIOSNotification,
  platformModule("PushNotificationIOS", pushAdvice, pushStatics, {
    FetchResult: Object.freeze({
      NewData: "UIBackgroundFetchResultNewData",
      NoData: "UIBackgroundFetchResultNoData",
      ResultFailed: "UIBackgroundFetchResultFailed",
    } as const),
  }),
);

/** Dynamic colors are an iOS feature; the contract is the one PlatformColor already has. */
export function DynamicColorIOS(_tuple?: { light: unknown; dark: unknown }): never {
  throw new RokuHostError(
    "C05_PLATFORM_COLOR",
    "DynamicColorIOS is not available on Roku: platform colors do not exist here. Use a color string or number",
  );
}

/** The internal hook behind Pressable. */
export const usePressability: Failing = (): never =>
  unavailable("usePressability", "It is internal to React Native; use Pressable.");

const internal = (use: string) => `It is unstable and internal to React Native. ${use}`;
export const unstable_NativeView = platformComponent("unstable_NativeView", internal("Use View."));
export const unstable_NativeText = platformComponent("unstable_NativeText", internal("Use Text."));
export const unstable_TextAncestorContext = platformComponent(
  "unstable_TextAncestorContext",
  internal("Nothing reads it on Roku."),
);
export const unstable_VirtualView = platformComponent(
  "unstable_VirtualView",
  internal("Use FlatList for long content."),
);
export const unstable_VirtualColumn = platformComponent(
  "unstable_VirtualColumn",
  internal("Use FlatList."),
);
export const unstable_VirtualRow = platformComponent(
  "unstable_VirtualRow",
  internal("Use a horizontal FlatList."),
);
export const unstable_VirtualColumnGenerator = platformModule(
  "unstable_VirtualColumnGenerator",
  internal("Use FlatList."),
  ["next"],
  { initial: Object.freeze({ itemCount: 0 }) },
);
export class unstable_VirtualArray {
  constructor(_input?: ArrayLike<unknown>) {
    unavailable("unstable_VirtualArray", internal("Use an array and FlatList."));
  }
  at(_index: number): never {
    return unavailable("unstable_VirtualArray.at", "");
  }
  get size(): never {
    return unavailable("unstable_VirtualArray.size", "");
  }
}
export const unstable_createVirtualCollectionView: Failing = (): never =>
  unavailable("unstable_createVirtualCollectionView", internal("Use FlatList."));
export const unstable_getScrollParent: Failing = (): never =>
  unavailable("unstable_getScrollParent", internal("Keep a ref to the ScrollView."));
