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
  expect(() => (nativeModuleStub("RNSound") as { play(): void }).play()).toThrow(
    /C03_NATIVE_MODULE/,
  );
});

it("answers what @react-native-clipboard/clipboard awaits: an empty clipboard that cannot be set", async () => {
  resetNativeModuleStubs();
  const clipboard = nativeModuleStub("RNCClipboard") as Record<string, () => Promise<unknown>>;
  await expect(clipboard.getString()).resolves.toBe("");
  await expect(clipboard.getStrings()).resolves.toEqual([]);
  await expect(clipboard.hasString()).resolves.toBe(false);
  expect(() =>
    (nativeModuleStub("RNCClipboard") as { setString(s: string): unknown }).setString("a"),
  ).toThrow(/C03_NATIVE_MODULE/);
  // The listener protocol the library uses to watch the clipboard stays silent.
  expect(
    (nativeModuleStub("RNCClipboard") as { setListener(): unknown }).setListener(),
  ).toBeUndefined();
});

it("keeps unsupported clipboard snapshots empty after a caller edits an earlier result", async () => {
  const clipboard = nativeModuleStub("RNCClipboard") as { getStrings(): Promise<string[]> };
  const local = await clipboard.getStrings();
  local.push("edited by the application");
  await expect(clipboard.getStrings()).resolves.toEqual([]);
  expect(local).toEqual(["edited by the application"]);
});

it("answers what react-native-bootsplash reads: no splash is showing, and hide resolves", async () => {
  resetNativeModuleStubs();
  const splash = nativeModuleStub("RNBootSplash") as {
    hide(fade: boolean): Promise<void>;
    isVisible(): boolean;
    getConstants(): { darkModeEnabled: boolean };
  };
  await expect(splash.hide(true).then(() => "done")).resolves.toBe("done");
  expect(splash.isVisible()).toBe(false);
  expect(splash.getConstants().darkModeEnabled).toBe(false);
});

it("refuses missing native actions even when their names suggest cleanup", async () => {
  const auth = nativeModuleStub("RNAuthFixture") as Record<string, () => unknown>;
  for (const method of [
    "signIn",
    "signOut",
    "removeCredentials",
    "deleteCredentials",
    "resetCredentials",
  ])
    expect(() => auth[method]()).toThrow();
  for (const method of [
    "signOutAsync",
    "clearCredentialsAsync",
    "writeAsync",
    "purchaseAsync",
    "setItemAsync",
  ])
    await expect(auth[method]()).rejects.toThrow();
  for (const method of ["sign", "signMessage", "signData", "signTransaction", "pinCertificate"]) {
    expect(() => auth[method](), method).toThrow(/C03_NATIVE_PROTECTION/);
  }
});
