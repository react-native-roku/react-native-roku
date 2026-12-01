import { createElement } from "react";
import { describe, expect, it } from "vitest";
import * as ReactNative from "./index";
import { RokuHostError } from "../scene/sceneGraph.types";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { View } from "./primitives";

const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 8 }),
};
const failsWith = (code: string, work: () => unknown, mention?: string) => {
  let error: unknown;
  try {
    work();
  } catch (thrown) {
    error = thrown;
  }
  expect(error).toBeInstanceOf(RokuHostError);
  expect((error as RokuHostError).code).toBe(code);
  if (mention) expect((error as RokuHostError).message).toContain(mention);
};

/** Android- and iOS-only APIs: importing works, using one throws C32_PLATFORM_API. */
const R = ReactNative as unknown as Record<string, any>;
const modules: Record<string, string[]> = {
  PermissionsAndroid: [
    "check",
    "checkPermission",
    "request",
    "requestMultiple",
    "requestPermission",
  ],
  ToastAndroid: ["show", "showWithGravity", "showWithGravityAndOffset"],
  ActionSheetIOS: [
    "dismissActionSheet",
    "showActionSheetWithOptions",
    "showShareActionSheetWithOptions",
  ],
  Settings: ["clearWatch", "get", "set", "watchKeys"],
  Clipboard: ["getString", "setString"],
  Networking: ["abortRequest", "addListener", "clearCookies", "sendRequest"],
  PushNotificationIOS: [
    "addEventListener",
    "requestPermissions",
    "getInitialNotification",
    "setApplicationIconBadgeNumber",
    "removeEventListener",
  ],
  unstable_VirtualColumnGenerator: ["next"],
  TouchableNativeFeedback: [
    "Ripple",
    "SelectableBackground",
    "SelectableBackgroundBorderless",
    "canUseNativeForeground",
  ],
};
const components = [
  "DrawerLayoutAndroid",
  "ProgressBarAndroid",
  "TouchableNativeFeedback",
  "InputAccessoryView",
  "unstable_NativeView",
  "unstable_NativeText",
  "unstable_TextAncestorContext",
  "unstable_VirtualView",
  "unstable_VirtualColumn",
  "unstable_VirtualRow",
];
const functions = [
  "usePressability",
  "unstable_createVirtualCollectionView",
  "unstable_getScrollParent",
];

describe("Android and iOS only APIs", () => {
  it("import without throwing, and are the exports of the adapter", () => {
    for (const name of [
      ...Object.keys(modules),
      ...components,
      ...functions,
      "Touchable",
      "unstable_VirtualArray",
      "DynamicColorIOS",
    ])
      expect(R[name], name).toBeDefined();
  });

  it.each(Object.entries(modules))(
    "%s: every method throws C32_PLATFORM_API naming it",
    (name, methods) => {
      for (const method of methods)
        failsWith("C32_PLATFORM_API", () => R[name][method](), `${name}.${method}`);
    },
  );

  it("keep the constants that guards read, so reading them does not throw", () => {
    expect(R.ToastAndroid.SHORT).toBe(0);
    expect(R.ToastAndroid.LONG).toBe(1);
    expect(R.PermissionsAndroid.RESULTS).toEqual({
      DENIED: "denied",
      GRANTED: "granted",
      NEVER_ASK_AGAIN: "never_ask_again",
    });
    expect(R.PermissionsAndroid.PERMISSIONS.CAMERA).toBe("android.permission.CAMERA");
    expect(R.PermissionsAndroid.PERMISSIONS.ADD_VOICEMAIL).toBe(
      "com.android.voicemail.permission.ADD_VOICEMAIL",
    );
    expect(Object.keys(R.PermissionsAndroid.PERMISSIONS).length).toBeGreaterThan(40);
    expect(R.PushNotificationIOS.FetchResult.NoData).toBe("UIBackgroundFetchResultNoData");
  });

  it("explain what to use on Roku", () => {
    failsWith("C32_PLATFORM_API", () => R.Settings.get("a"), "AsyncStorage");
    failsWith("C32_PLATFORM_API", () => R.Networking.sendRequest(), "fetch");
    failsWith("C32_PLATFORM_API", () => R.ToastAndroid.show("hi", R.ToastAndroid.SHORT), "Alert");
    failsWith(
      "C32_PLATFORM_API",
      () => R.ActionSheetIOS.showActionSheetWithOptions({}, () => {}),
      "Modal",
    );
    failsWith(
      "C32_PLATFORM_API",
      () => R.PermissionsAndroid.request("x"),
      "no runtime permissions",
    );
  });

  it("components throw when rendered or when a static helper is called", () => {
    for (const name of components) failsWith("C32_PLATFORM_API", () => R[name]({}), name);
    failsWith("C32_PLATFORM_API", () => R.ProgressBarAndroid({}), "ActivityIndicator");
  });

  it("a component fails the render that mounts it", async () => {
    const scene = new RecordingSceneGraph(),
      root = createNativeRoot(scene, { text, viewport: { width: 800, height: 600 } });
    try {
      let thrown: unknown;
      try {
        root.render(createElement(View, {}, createElement(R.DrawerLayoutAndroid, {})));
        await root.whenCommitted();
        root.flush();
      } catch (error) {
        thrown = error;
      }
      expect(String(thrown)).toContain("C32_PLATFORM_API");
    } finally {
      root.unmount();
    }
  });

  it("functions, the class and the Touchable mixin throw when used", () => {
    for (const name of functions) failsWith("C32_PLATFORM_API", () => R[name](), name);
    failsWith("C32_PLATFORM_API", () => new R.unstable_VirtualArray([1]), "unstable_VirtualArray");
    failsWith("C32_PLATFORM_API", () => new R.PushNotificationIOS({}), "PushNotificationIOS");
    failsWith("C32_PLATFORM_API", () => R.Touchable.Mixin, "Pressable");
    failsWith("C32_PLATFORM_API", () => R.Touchable.renderDebugView(), "Pressable");
  });

  it("DynamicColorIOS keeps PlatformColor's contract", () => {
    failsWith("C05_PLATFORM_COLOR", () => R.DynamicColorIOS({ light: "#fff", dark: "#000" }));
    failsWith("C05_PLATFORM_COLOR", () => R.PlatformColor("label"));
  });

  it("NativeDialogManagerAndroid is null, as it is on iOS", () => {
    expect(R.NativeDialogManagerAndroid).toBeNull();
  });
});

describe("native module registration", () => {
  it("imports, and using it throws the native module or component codes", () => {
    failsWith("C03_NATIVE_COMPONENT", () => R.codegenNativeComponent("Thing"), "view manager");
    failsWith("C03_NATIVE_COMPONENT", () => R.codegenNativeCommands({ supportedCommands: [] }));
    failsWith("C03_NATIVE_MODULE", () => R.registerCallableModule("Module", {}), "native caller");
    for (const method of [
      "get",
      "getWithFallback_DEPRECATED",
      "setRuntimeConfigProvider",
      "unstable_hasStaticViewConfig",
    ])
      failsWith("C03_NATIVE_COMPONENT", () => R.NativeComponentRegistry[method]("Thing"));
  });
});
