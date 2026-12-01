import { describe, expect, it } from "vitest";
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
  it("opens no settings, and rejects the Android-only intent as Expo does elsewhere", async () => {
    await expect(openSettings()).resolves.toBeUndefined();
    await expect(sendIntent("x")).rejects.toThrow("Android");
  });
});
