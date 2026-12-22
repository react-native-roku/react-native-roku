import { expect, it } from "vitest";
import { TurboModuleRegistry } from "../react-native/nativeModules";
import { NativeModules as platformModules } from "../react-native/environment";
import { registerNativeModule, type RokuNativeModuleFactory } from "./nativeModuleRegistry";

// @ts-expect-error The build list is plain JavaScript.
const { builtInNativeModules } = (await import("../../legacy/builtInNativeModules.mjs")) as {
  builtInNativeModules: { name: string; file: string; packages: string[] }[];
};

it("has one source file for each built-in native module in the historical fixtures", async () => {
  expect(builtInNativeModules).toHaveLength(10);
  for (const { name, file } of builtInNativeModules)
    expect(file.endsWith(`/legacy/builtInModules/${name}.ts`)).toBe(true);
});

it("builds each built-in module on its first lookup, once, through every route", async () => {
  for (const { name } of builtInNativeModules) {
    const { default: create } = (await import(`../../legacy/builtInModules/${name}.ts`)) as {
      default: RokuNativeModuleFactory;
    };
    let calls = 0;
    registerNativeModule(name, (platform) => (calls++, create(platform)));
    expect(calls).toBe(0);
    const module = TurboModuleRegistry.getEnforcing(name);
    expect(module).toBeTypeOf("object");
    expect(TurboModuleRegistry.get(name)).toBe(module);
    expect((platformModules as Record<string, unknown>)[name]).toBe(module);
    expect(calls).toBe(1);
  }
});
