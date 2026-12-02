import { createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { Text } from "../react-native/primitives";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import Clipboard, { useClipboard } from "./clipboard";

const warnings = developmentWarnings();
afterEach(() => {
  Clipboard.removeAllListeners();
  Clipboard.setStrings([]);
});

it("stores copies of text arrays and removes exactly the registered subscription", async () => {
  const callback = vi.fn();
  const first = Clipboard.addListener(callback);
  const second = Clipboard.addListener(callback);
  first.remove();
  first.remove();
  const input = ["hello", "world"];
  Clipboard.setStrings(input);
  input[0] = "changed";
  expect(await Clipboard.getString()).toBe("hello");
  const result = await Clipboard.getStrings();
  result[0] = "changed";
  expect(await Clipboard.getStrings()).toEqual(["hello", "world"]);
  expect(await Clipboard.hasString()).toBe(true);
  expect(callback).toHaveBeenCalledTimes(1);
  Clipboard.removeAllListeners();
  second.remove();
  Clipboard.setString("");
  expect(await Clipboard.hasString()).toBe(false);
  expect(callback).toHaveBeenCalledTimes(1);
});

it("updates a mounted clipboard hook after imperative writes and hook writes", async () => {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, {
    viewport: { width: 400, height: 300 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 30 }) },
  });
  const label = () => [...scene.nodes.values()].find((node) => node.type === "label")?.fields.text;
  let write: ((value: string) => void) | undefined;
  function Screen() {
    const [value, setValue] = useClipboard();
    write = setValue;
    return createElement(Text, null, value);
  }
  try {
    Clipboard.setString("before mount");
    root.render(createElement(Screen));
    await root.whenCommitted();
    expect(label()).toBe("before mount");
    root.runSync(() => Clipboard.setString("imperative"));
    root.flush();
    expect(label()).toBe("imperative");
    root.runSync(() => write?.("hook write"));
    root.flush();
    expect(label()).toBe("hook write");
    expect(await Clipboard.getString()).toBe("hook write");
  } finally {
    root.unmount();
  }
});

it("keeps the text when an image API is called and warns once", async () => {
  Clipboard.setString("copy me");
  Clipboard.setImage("aGVsbG8=");
  expect(await Clipboard.hasImage()).toBe(false);
  expect(await Clipboard.getImagePNG()).toBe("");
  expect(await Clipboard.getImageJPG()).toBe("");
  expect(await Clipboard.getString()).toBe("copy me");
  expect(warnings.count("C32_PLATFORM_API")).toBe(1);
});
