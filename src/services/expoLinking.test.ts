import { describe, expect, it, vi } from "vitest";
import { bindNativeEnvironment } from "../react-native/environment";
import { NativeSystemState } from "../react-native/NativeSystemState";
import { Linking } from "../react-native/linking";
import { developmentWarnings } from "../host/degrade.fixture";
import {
  addEventListener,
  clearInitialURL,
  createURL,
  getLinkingURL,
  hasCustomScheme,
  openSettings,
  parse,
  parseInitialURLAsync,
  resolveScheme,
  sendIntent,
} from "./expoLinking";

const warnings = developmentWarnings();

describe("expo-linking", () => {
  it("builds a deep link the way Expo does, with the given scheme", () => {
    expect(createURL("settings/profile", { scheme: "myapp" })).toBe("myapp://settings/profile");
    expect(createURL("/x", { scheme: "myapp", isTripleSlashed: true })).toBe("myapp:///x");
    expect(
      createURL("x y", { scheme: "myapp", queryParams: { a: "1", b: undefined, c: null, d: 2 } }),
    ).toBe("myapp://x%20y?a=1&d=2");
    expect(createURL(undefined, { scheme: "myapp" })).toBe("myapp://");
    expect(warnings.count("C09_EXTERNAL_URL")).toBe(0);
  });
  it("uses Expo Go's scheme when the app has none, and says so once", () => {
    expect(hasCustomScheme()).toBe(false);
    expect(createURL("path")).toBe("exp://path");
    expect(resolveScheme()).toBe("exp");
    expect(warnings.count("C09_EXTERNAL_URL")).toBe(1);
  });
  it("parses links back into scheme, host, path and query", () => {
    expect(parse("myapp://host/some/path?x=1&y=two")).toEqual({
      scheme: "myapp",
      hostname: "host",
      path: "some/path",
      queryParams: { x: "1", y: "two" },
    });
    expect(parse("plain/path")).toMatchObject({ scheme: null, path: "plain/path" });
    expect(() => parse("")).toThrow("cannot be empty");
  });
  it("has no launch link and no events, and cleans up without error", async () => {
    expect(getLinkingURL()).toBeNull();
    expect(clearInitialURL()).toBeUndefined();
    expect(await parseInitialURLAsync()).toEqual({
      scheme: null,
      hostname: null,
      path: null,
      queryParams: null,
    });
    expect(addEventListener("url", () => {}).remove()).toBeUndefined();
  });
  it("keeps the initial URL and forwards each subsequent launch to both adapters while subscribed", async () => {
    const initialURL = "shelf://item/3?q=test";
    const system = new NativeSystemState({ initialURL, linkingURL: initialURL });
    const unbind = bindNativeEnvironment({ system, viewport: { width: 800, height: 600 } });
    const expo = vi.fn(),
      rn = vi.fn();
    const a = addEventListener("url", expo),
      b = Linking.addEventListener("url", rn);
    try {
      expect(getLinkingURL()).toBe(initialURL);
      expect(await parseInitialURLAsync()).toMatchObject({
        hostname: "item",
        path: "3",
        queryParams: { q: "test" },
      });
      clearInitialURL();
      expect(getLinkingURL()).toBeNull();
      const url = "shelf://item/4";
      system.publish({ linkingURL: url });
      system.publish({ linkingURL: url });
      expect(expo.mock.calls).toEqual([[{ url }], [{ url }]]);
      expect(rn.mock.calls).toEqual(expo.mock.calls);
      expect(getLinkingURL()).toBe(url);
      expect(await Linking.getInitialURL()).toBe(initialURL);
    } finally {
      a.remove();
      b.remove();
      unbind();
    }
    system.publish({ linkingURL: "shelf://item/5" });
    expect(expo).toHaveBeenCalledTimes(2);
    expect(rn).toHaveBeenCalledTimes(2);
    expect(getLinkingURL()).toBeNull();
  });
  it("opens no settings, and rejects the Android-only intent as Expo does elsewhere", async () => {
    await expect(openSettings()).resolves.toBeUndefined();
    await expect(sendIntent("x")).rejects.toThrow("Android");
  });
});
