import { createElement } from "react";
import { expect, it } from "vitest";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { Text } from "../react-native/primitives";
import { KeyboardChatScrollView } from "../react-native/keyboardController";
import { AESEncryptionKey, aesEncryptAsync } from "../compatibility/legacyCrypto";
import { useIsWiredHeadphonesConnected } from "../services/deviceInfo";
import { isAvailableAsync, setItem } from "../services/secureStore";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { developmentWarnings } from "./degrade.fixture";

const warnings = developmentWarnings();

it("keeps children, returns an idle hook result and warns once per fallback", async () => {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, {
    viewport: { width: 300, height: 200 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 10 }) },
  });
  const observations: Array<{ loading: boolean; result: boolean }> = [];
  function App({ label }: { label: string }) {
    observations.push(useIsWiredHeadphonesConnected());
    return createElement(KeyboardChatScrollView, null, createElement(Text, null, label));
  }
  try {
    root.render(createElement(App, { label: "first" }));
    await root.whenCommitted();
    root.render(createElement(App, { label: "second" }));
    await root.whenCommitted();
    expect([...scene.nodes.values()].some((node) => node.fields.text === "second")).toBe(true);
    expect(observations).toEqual([
      { loading: false, result: false },
      { loading: false, result: false },
    ]);
    expect(observations[0]).toBe(observations[1]);
    await expect(isAvailableAsync()).resolves.toBe(false);
    await expect(isAvailableAsync()).resolves.toBe(false);
    expect(warnings.all()).toEqual([
      expect.stringContaining("react-native-device-info.useIsWiredHeadphonesConnected"),
      expect.stringContaining("react-native-keyboard-controller.KeyboardChatScrollView"),
      expect.stringContaining("expo-secure-store.isAvailableAsync"),
    ]);
  } finally {
    root.unmount();
  }
});

it("refuses an unavailable cryptographic operation before returning bytes", async () => {
  await expect(AESEncryptionKey.generate()).rejects.toThrow("C21_CIPHER");
  await expect(aesEncryptAsync()).rejects.toThrow("C21_CIPHER");
});

it("reports that the synchronous secure write cannot be made", () => {
  expect(() => setItem("session", "value")).toThrow(/C21_SECRET_POLICY.*SecureStore\.setItemAsync/);
});
