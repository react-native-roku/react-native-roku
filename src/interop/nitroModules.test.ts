import { describe, expect, it } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { RokuHostError } from "../scene/sceneGraph.types";
import { NitroModules, callback, getHostComponent, isRuntimeAlive } from "./nitroModules";

const warnings = developmentWarnings();

describe("react-native-nitro-modules", () => {
  it("lets a library ask for its hybrid object while it loads, with one warning for each object", () => {
    const first = NitroModules.createHybridObject("MMKV") as Record<string, () => unknown>;
    expect(NitroModules.createHybridObject("MMKV")).toBe(first);
    expect(warnings.count("C32_NITRO_UNAVAILABLE")).toBe(1);
    expect(String(first)).toBe("[HybridObject MMKV]");
    expect(NitroModules.hasHybridObject("MMKV")).toBe(false);
    expect(NitroModules.getAllHybridObjectNames()).toEqual([]);
    // Not a promise, not an ES module, and nothing a serializer would walk.
    expect((first as unknown as { then?: unknown }).then).toBeUndefined();
    expect(JSON.stringify({ first })).toBe(`{"first":{}}`);
  });
  it("does nothing, and says so once, when a method of an ordinary object is called", () => {
    const store = NitroModules.createHybridObject("Counter") as Record<string, () => unknown>;
    warnings.warn.mockClear();
    expect(store.increment()).toBeUndefined();
    expect(store.increment()).toBeUndefined();
    expect(warnings.all().filter((line) => line.includes("does nothing"))).toHaveLength(1);
  });
  it("throws when a method of a cryptographic or secret-holding object is called, instead of giving a made-up result", () => {
    for (const name of [
      "Cipher",
      "Hash",
      "Hmac",
      "Random",
      "Pbkdf2",
      "KeyObjectHandle",
      "Sign",
      "Ed25519",
    ]) {
      const object = NitroModules.createHybridObject(name) as Record<string, () => unknown>;
      let error: unknown;
      try {
        object.update();
      } catch (thrown) {
        error = thrown;
      }
      expect(error, name).toBeInstanceOf(RokuHostError);
      expect((error as RokuHostError).code).toBe("C32_NITRO_UNAVAILABLE");
      expect((error as RokuHostError).message).toContain(name);
    }
  });
  it("boxes values, wraps callbacks as themselves and draws a native view's children", () => {
    expect(NitroModules.box(5).unbox()).toBe(5);
    const fn = () => 1;
    expect(callback(fn)).toBe(fn);
    expect(isRuntimeAlive()).toBe(true);
    expect(getHostComponent("HybridCamera", () => ({}))).toBeDefined();
  });
});
