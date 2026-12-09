import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import * as ReactNative from "./index";
import { developmentWarnings } from "../host/degrade.fixture";
import { RokuHostError } from "../scene/sceneGraph.types";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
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

/**
 * Android- and iOS-only APIs import on Roku and do not crash the app: they give
 * what React Native gives a platform without them, and warn once with
 * C32_PLATFORM_API. Only an API whose made-up answer would be wrong still throws.
 */
const R = ReactNative as unknown as Record<string, any>;
const warnings = developmentWarnings();

async function rendered(element: unknown) {
  const scene = new RecordingSceneGraph(),
    root = createNativeRoot(scene, {
      text,
      input: new NativeInput(),
      viewport: { width: 800, height: 600 },
    });
  try {
    root.render(element as never);
    await root.whenCommitted();
    return [...scene.nodes.values()];
  } finally {
    root.unmount();
  }
}

describe("Android and iOS only APIs import", () => {
  it("every one of them is exported", () => {
    for (const name of [
      "PermissionsAndroid",
      "ToastAndroid",
      "ActionSheetIOS",
      "Settings",
      "Clipboard",
      "Networking",
      "PushNotificationIOS",
      "DrawerLayoutAndroid",
      "ProgressBarAndroid",
      "TouchableNativeFeedback",
      "InputAccessoryView",
      "Touchable",
      "DynamicColorIOS",
      "unstable_NativeView",
      "unstable_NativeText",
      "unstable_TextAncestorContext",
      "unstable_VirtualView",
      "unstable_VirtualColumn",
      "unstable_VirtualRow",
      "unstable_VirtualColumnGenerator",
      "unstable_VirtualArray",
      "unstable_createVirtualCollectionView",
      "unstable_getScrollParent",
      "usePressability",
    ])
      expect(R[name], name).toBeDefined();
  });
});

describe("modules answer as React Native does on a platform without them", () => {
  it("PermissionsAndroid: check is false, request is denied, requestMultiple is empty", async () => {
    const P = R.PermissionsAndroid;
    await expect(P.check(P.PERMISSIONS.CAMERA)).resolves.toBe(false);
    await expect(P.checkPermission(P.PERMISSIONS.CAMERA)).resolves.toBe(false);
    await expect(P.request(P.PERMISSIONS.CAMERA)).resolves.toBe("denied");
    await expect(P.request(P.PERMISSIONS.CAMERA)).resolves.toBe(P.RESULTS.DENIED);
    await expect(P.requestPermission(P.PERMISSIONS.CAMERA)).resolves.toBe(false);
    await expect(P.requestMultiple([P.PERMISSIONS.CAMERA])).resolves.toEqual({});
    expect(warnings.count("C32_PLATFORM_API")).toBe(1);
    expect(warnings.all()[0]).toContain("PermissionsAndroid");
  });

  it("keeps the constants that guards read", () => {
    expect(R.ToastAndroid.SHORT).toBe(0);
    expect(R.ToastAndroid.LONG).toBe(1);
    expect(R.PermissionsAndroid.RESULTS).toEqual({
      DENIED: "denied",
      GRANTED: "granted",
      NEVER_ASK_AGAIN: "never_ask_again",
    });
    expect(R.PermissionsAndroid.PERMISSIONS.CAMERA).toBe("android.permission.CAMERA");
    expect(Object.keys(R.PermissionsAndroid.PERMISSIONS).length).toBeGreaterThan(40);
    expect(R.PushNotificationIOS.FetchResult.NoData).toBe("UIBackgroundFetchResultNoData");
    expect(warnings.count("C32_PLATFORM_API")).toBe(0);
  });

  it("accepts the local network permission and returns the non-Android answers without prompting", async () => {
    const permissions = ReactNative.PermissionsAndroid;
    const local = permissions.PERMISSIONS.ACCESS_LOCAL_NETWORK;
    expect(local).toBe("android.permission.ACCESS_LOCAL_NETWORK");
    const requested = Object.freeze([local, permissions.PERMISSIONS.CAMERA, local]);
    await expect(permissions.check(local)).resolves.toBe(false);
    await expect(permissions.request(local)).resolves.toBe(permissions.RESULTS.DENIED);
    await expect(permissions.requestMultiple(requested)).resolves.toEqual({});
    await expect(permissions.requestMultiple([])).resolves.toEqual({});
    expect(requested).toEqual([local, permissions.PERMISSIONS.CAMERA, local]);
    expect(warnings.count("C32_PLATFORM_API")).toBe(1);
  });

  it("ToastAndroid, ActionSheetIOS and Settings.set do nothing", () => {
    expect(R.ToastAndroid.show("hi", R.ToastAndroid.SHORT)).toBeUndefined();
    expect(R.ToastAndroid.showWithGravity("hi", 0, R.ToastAndroid.TOP)).toBeUndefined();
    expect(R.ToastAndroid.showWithGravityAndOffset("hi", 0, 0, 0, 0)).toBeUndefined();
    expect(warnings.count("C32_PLATFORM_API")).toBe(1);
    const chosen = vi.fn();
    expect(R.ActionSheetIOS.showActionSheetWithOptions({ options: ["a"] }, chosen)).toBeUndefined();
    expect(R.ActionSheetIOS.showShareActionSheetWithOptions({}, vi.fn(), vi.fn())).toBeUndefined();
    expect(R.ActionSheetIOS.dismissActionSheet()).toBeUndefined();
    expect(chosen).not.toHaveBeenCalled();
    expect(R.Settings.set({ a: 1 })).toBeUndefined();
    expect(R.Settings.clearWatch(1)).toBeUndefined();
    // One warning for each of the three APIs.
    expect(warnings.count("C32_PLATFORM_API")).toBe(3);
  });

  it("Settings reads nothing, as it does on Android", () => {
    expect(R.Settings.get("a")).toBeNull();
    expect(R.Settings.watchKeys(["a"], () => {})).toBe(-1);
    expect(warnings.count("C32_PLATFORM_API")).toBe(1);
  });

  it("Clipboard is always empty and drops copies", async () => {
    await expect(R.Clipboard.getString()).resolves.toBe("");
    expect(R.Clipboard.setString("x")).toBeUndefined();
    await expect(R.Clipboard.getString()).resolves.toBe("");
    expect(warnings.count("C32_PLATFORM_API")).toBe(1);
  });

  it("Networking ignores listeners, aborts and cookies, but cannot send a request", () => {
    expect(R.Networking.abortRequest(1)).toBeUndefined();
    expect(() => R.Networking.addListener("x", () => {}).remove()).not.toThrow();
    const done = vi.fn();
    R.Networking.clearCookies(done);
    expect(done).toHaveBeenCalledWith(false);
    expect(warnings.count("C32_PLATFORM_API")).toBe(1);
    failsWith("C32_PLATFORM_API", () => R.Networking.sendRequest(), "fetch");
  });

  it("PushNotificationIOS has no permissions, notifications or initial notification", async () => {
    const P = R.PushNotificationIOS;
    await expect(P.requestPermissions()).resolves.toEqual({
      alert: false,
      badge: false,
      sound: false,
    });
    await expect(P.getInitialNotification()).resolves.toBeNull();
    const badge = vi.fn(),
      delivered = vi.fn();
    P.getApplicationIconBadgeNumber(badge);
    P.getDeliveredNotifications(delivered);
    expect(badge).toHaveBeenCalledWith(0);
    expect(delivered).toHaveBeenCalledWith([]);
    expect(P.addEventListener("notification", () => {})).toBeUndefined();
    expect(P.setApplicationIconBadgeNumber(3)).toBeUndefined();
    const notification = new P({});
    expect(notification.getData()).toEqual({});
    expect(notification.getAlert()).toBeNull();
    expect(notification.finish("x")).toBeUndefined();
    expect(warnings.count("C32_PLATFORM_API")).toBe(1);
  });

  it("preserves fallback replies through throwing and rejecting optional callbacks", async () => {
    const observed: unknown[] = [];
    expect(() =>
      R.Networking.clearCookies((cleared: boolean) => {
        observed.push(cleared);
        throw Error("cookie observer unavailable");
      }),
    ).not.toThrow();
    R.PushNotificationIOS.getDeliveredNotifications(async (notifications: unknown[]) => {
      observed.push(notifications);
      throw Error("notification observer unavailable");
    });
    R.PushNotificationIOS.getApplicationIconBadgeNumber((badge: number) => observed.push(badge));
    await Promise.resolve();
    expect(observed).toEqual([false, [], 0]);
    expect(warnings.count("C32_PLATFORM_CALLBACK")).toBe(1);
    expect(warnings.count("C32_PLATFORM_API")).toBe(2);
  });

  it("gives each notification query its own empty snapshot", () => {
    const push = R.PushNotificationIOS;
    for (const name of ["getDeliveredNotifications", "getScheduledLocalNotifications"]) {
      push[name]((notifications: unknown[]) => notifications.push({ fixture: name }));
      const next = vi.fn();
      push[name](next);
      expect(next).toHaveBeenCalledExactlyOnceWith([]);
    }
    expect(warnings.count("C32_PLATFORM_API")).toBe(1);
  });

  it("the Touchable mixin is empty and draws no debug view", () => {
    expect(R.Touchable.Mixin).toEqual({});
    expect(R.Touchable.renderDebugView()).toBeNull();
    expect(warnings.count("C32_PLATFORM_API")).toBe(1);
  });

  it("unstable_getScrollParent finds none and unstable_VirtualArray reads its input", () => {
    expect(R.unstable_getScrollParent({})).toBeNull();
    expect(warnings.count("C32_PLATFORM_API")).toBe(1);
    const array = new R.unstable_VirtualArray([4, 5]);
    expect([array.size, array.at(1)]).toEqual([2, 5]);
  });

  it("usePressability gives handlers that call the config's callbacks, and warns once that a View is not pressed", async () => {
    const calls: string[] = [];
    let handlers: Record<string, (event?: unknown) => unknown> | undefined;
    let disabled = false;
    function Consumer() {
      handlers = R.usePressability({
        disabled,
        onFocus: () => calls.push("focus"),
        onBlur: () => calls.push("blur"),
        onPressIn: () => calls.push("in"),
        onPress: () => calls.push("press"),
        onPressOut: () => calls.push("out"),
      });
      return createElement(View, handlers as never);
    }
    const nodes = await rendered(createElement(Consumer));
    expect(nodes.length).toBeGreaterThan(0);
    handlers!.onFocus!();
    handlers!.onClick!({});
    handlers!.onResponderGrant!({});
    handlers!.onResponderRelease!({});
    handlers!.onBlur!();
    expect(calls).toEqual(["focus", "in", "press", "out", "in", "press", "out", "blur"]);
    expect(handlers!.onStartShouldSetResponder!()).toBe(true);
    disabled = true;
    calls.length = 0;
    await rendered(createElement(Consumer));
    handlers!.onClick!({});
    expect(calls).toEqual([]);
    expect(handlers!.onStartShouldSetResponder!()).toBe(false);
    expect(R.usePressability).toBeTypeOf("function");
    expect(warnings.count("C32_PLATFORM_API")).toBe(1);
  });

  it("only APIs whose made-up answer would be wrong still throw", () => {
    failsWith("C32_PLATFORM_API", () => R.Networking.sendRequest(), "Networking.sendRequest");
    failsWith("C32_PLATFORM_API", () => R.unstable_createVirtualCollectionView(), "FlatList");
    failsWith("C32_PLATFORM_API", () => R.unstable_VirtualColumnGenerator.next(), "FlatList");
  });
});

describe("components draw their children, or nothing", () => {
  it("DrawerLayoutAndroid draws its children and warns once", async () => {
    const nodes = await rendered(
      createElement(
        View,
        null,
        createElement(
          R.DrawerLayoutAndroid,
          { nativeID: "drawer" },
          createElement(View, { nativeID: "content" }),
        ),
        createElement(R.DrawerLayoutAndroid, null),
      ),
    );
    expect(nodes.some((node) => node.fields.id === "content")).toBe(true);
    expect(warnings.count("C32_PLATFORM_API")).toBe(1);
  });

  it("ProgressBarAndroid is a spinner, or nothing when determinate", async () => {
    const spinner = await rendered(createElement(R.ProgressBarAndroid, {}));
    const bar = await rendered(createElement(R.ProgressBarAndroid, { indeterminate: false }));
    expect(spinner.length).toBeGreaterThan(bar.length);
    expect(warnings.count("C32_PLATFORM_API")).toBe(1);
  });

  it("InputAccessoryView draws nothing", async () => {
    const nodes = await rendered(
      createElement(R.InputAccessoryView, null, createElement(View, { nativeID: "bar" })),
    );
    expect(nodes.some((node) => node.fields.id === "bar")).toBe(false);
    expect(warnings.count("C32_PLATFORM_API")).toBe(1);
  });

  it("TouchableNativeFeedback acts as TouchableOpacity", async () => {
    const T = R.TouchableNativeFeedback;
    const nodes = await rendered(
      createElement(
        T,
        { background: T.Ripple("#fff", false), useForeground: true, nativeID: "press" },
        createElement(View, { nativeID: "inside" }),
      ),
    );
    expect(nodes.some((node) => node.fields.id === "inside")).toBe(true);
    expect(T.canUseNativeForeground()).toBe(false);
    expect(T.SelectableBackground()).toEqual({
      type: "ThemeAttrAndroid",
      attribute: "selectableItemBackground",
    });
    expect(T.Ripple("#fff", true, 3)).toMatchObject({ type: "RippleAndroid", borderless: true });
    expect(warnings.count("C32_PLATFORM_API")).toBe(1);
  });

  it("unstable_NativeView, unstable_NativeText and the ancestor context are the View, Text and context Text uses", () => {
    expect(R.unstable_NativeView).toBe(ReactNative.View);
    expect(R.unstable_NativeText).toBe(ReactNative.Text);
    expect(R.unstable_TextAncestorContext._currentValue ?? false).toBe(false);
  });

  it("the experimental virtual containers draw their children", async () => {
    const nodes = await rendered(
      createElement(
        R.unstable_VirtualRow,
        null,
        createElement(View, { nativeID: "a" }),
        createElement(R.unstable_VirtualColumn, null, createElement(View, { nativeID: "b" })),
        createElement(R.unstable_VirtualView, null, createElement(View, { nativeID: "c" })),
      ),
    );
    for (const id of ["a", "b", "c"])
      expect(nodes.some((node) => node.fields.id === id)).toBe(true);
    expect(warnings.count("C32_PLATFORM_API")).toBe(3);
  });
});

describe("platform colors", () => {
  it("DynamicColorIOS gives its light color and PlatformColor draws as transparent, each with one warning", () => {
    expect(R.DynamicColorIOS({ light: "#fff", dark: "#000" })).toBe("#fff");
    expect(R.DynamicColorIOS({ light: "#eee", dark: "#111" })).toBe("#eee");
    expect(R.PlatformColor("label")).toBe("transparent");
    expect(R.PlatformColor("systemRed")).toBe("transparent");
    expect(warnings.count("C05_PLATFORM_COLOR")).toBe(2);
  });
});

describe("native module registration", () => {
  it("draws the children of a native component and drops commands, with warnings naming them", async () => {
    const Thing = R.codegenNativeComponent("Thing");
    const nodes = await rendered(
      createElement(Thing, null, createElement(View, { nativeID: "child" })),
    );
    expect(nodes.some((node) => node.fields.id === "child")).toBe(true);
    const commands = R.codegenNativeCommands({ supportedCommands: ["reload", "goBack"] });
    expect(commands.reload()).toBeUndefined();
    expect(commands.goBack()).toBeUndefined();
    expect(warnings.count("C03_NATIVE_COMPONENT")).toBe(3);
    expect(R.registerCallableModule("Module", {})).toBeUndefined();
    expect(R.registerCallableModule("Other", {})).toBeUndefined();
    expect(warnings.count("C03_NATIVE_MODULE")).toBe(1);
    for (const method of ["get", "getWithFallback_DEPRECATED"])
      expect(typeof R.NativeComponentRegistry[method]("Thing")).toBe("object");
    expect(R.NativeComponentRegistry.setRuntimeConfigProvider(() => ({}))).toBeUndefined();
    expect(R.NativeComponentRegistry.unstable_hasStaticViewConfig("Thing")).toBe(false);
  });

  it("drops a view manager command", () => {
    expect(R.UIManager.dispatchViewManagerCommand(1, "reload", [])).toBeUndefined();
    expect(warnings.count("C03_NATIVE_MANAGER")).toBe(1);
  });
});

describe("NativeDialogManagerAndroid", () => {
  it("is null, as it is on iOS", () => {
    expect(R.NativeDialogManagerAndroid).toBeNull();
  });
});
