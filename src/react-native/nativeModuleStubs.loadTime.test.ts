import { expect, it } from "vitest";
import { nativeModuleStub, resetNativeModuleStubs } from "./nativeModuleStubs";

it("gives react-native-sound the directory constants it reads while loading", () => {
  resetNativeModuleStubs();
  const sound = nativeModuleStub("RNSound") as { getDirectories(): Record<string, string> };
  expect(sound.getDirectories().MainBundlePath).toBe("");
  expect(Object.keys(sound.getDirectories()).sort()).toEqual([
    "MainBundlePath",
    "NSCachesDirectory",
    "NSDocumentDirectory",
    "NSLibraryDirectory",
  ]);
  // Other modules and methods keep the neutral answer.
  expect((nativeModuleStub("RNSound") as { play(): unknown }).play()).toBeUndefined();
  expect(
    (nativeModuleStub("RNOther") as { getDirectories(): unknown }).getDirectories(),
  ).toBeUndefined();
});
