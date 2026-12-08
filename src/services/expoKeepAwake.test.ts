import { createElement } from "react";
import { expect, it } from "vitest";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { Text } from "../react-native/primitives";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import * as KeepAwake from "./expoKeepAwake";
import * as WebBrowser from "./expoWebBrowser";

const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 8 }),
};

it("expo-keep-awake succeeds and says it is not available on Roku", async () => {
  expect(await KeepAwake.isAvailableAsync()).toBe(false);
  await KeepAwake.activateKeepAwakeAsync();
  await KeepAwake.activateKeepAwake("player");
  await KeepAwake.deactivateKeepAwake("player");
  const subscription = KeepAwake.addListener(() => {
    throw Error("never called");
  });
  subscription.remove();
  expect(KeepAwake.ExpoKeepAwakeTag).toBe("ExpoKeepAwakeDefaultTag");
  expect(KeepAwake.KeepAwakeEventState.RELEASE).toBe("release");
  // A screen that asks to stay awake still renders.
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, { viewport: { width: 640, height: 360 }, text });
  function Slideshow() {
    KeepAwake.useKeepAwake();
    return createElement(Text, {}, "slides");
  }
  try {
    root.render(createElement(Slideshow));
    await root.whenCommitted();
    expect([...scene.nodes.values()].some((node) => node.fields.text === "slides")).toBe(true);
  } finally {
    root.unmount();
  }
});

it("expo-web-browser resolves opening a page as cancelled and rejects a sign-in with what to do instead", async () => {
  await expect(WebBrowser.openBrowserAsync("https://example.com")).resolves.toEqual({
    type: "cancel",
  });
  await expect(
    WebBrowser.openAuthSessionAsync("https://example.com/auth", "app://done"),
  ).rejects.toThrow(/device code flow/);
  expect(await WebBrowser.dismissBrowser()).toEqual({ type: "dismiss" });
  WebBrowser.dismissAuthSession();
  expect(WebBrowser.maybeCompleteAuthSession()).toEqual({
    type: "failed",
    message: "Not supported on this platform",
  });
  expect(await WebBrowser.getCustomTabsSupportingBrowsersAsync()).toEqual({
    browserPackages: [],
    servicePackages: [],
  });
  expect(await WebBrowser.warmUpAsync()).toEqual({});
  expect(await WebBrowser.mayInitWithUrlAsync("https://example.com")).toEqual({});
  expect(await WebBrowser.coolDownAsync()).toEqual({});
  expect(WebBrowser.WebBrowserResultType.CANCEL).toBe("cancel");
  expect(WebBrowser.WebBrowserPresentationStyle.PAGE_SHEET).toBe("pageSheet");
});
