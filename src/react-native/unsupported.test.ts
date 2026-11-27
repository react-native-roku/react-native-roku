import { createElement } from "react";
import { expect, it } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import * as ReactNative from "./index";

const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 8 }),
};

it.each([
  ["VirtualizedList", "Use FlatList instead."],
  ["Switch", "Build the toggle from a Pressable."],
  ["StatusBar", "Roku apps have no status bar"],
  ["KeyboardAvoidingView", "a plain View is enough"],
] as const)("stays importable but explains that %s cannot render", async (name, advice) => {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, { text, viewport: { width: 320, height: 180 } });
  try {
    const failure = await (async () => {
      root.render(createElement(ReactNative[name]));
      await root.whenCommitted();
    })().then(
      () => undefined,
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toContain(`${name} is not supported on Roku`);
    expect((failure as Error).message).toContain(advice);
  } finally {
    try {
      root.unmount();
    } catch {
      // The failed render is reported again during retirement.
    }
  }
  expect(scene.nodes.size).toBe(1);
});

it("exports real implementations, not placeholders, for implemented core components", () => {
  for (const name of [
    "Image",
    "ImageBackground",
    "ScrollView",
    "FlatList",
    "TextInput",
    "ActivityIndicator",
    "Modal",
    "TouchableOpacity",
    "TouchableHighlight",
    "TouchableWithoutFeedback",
  ] as const) {
    const component = ReactNative[name] as { displayName?: string };
    expect(component.displayName ?? "", name).not.toMatch(/^RokuUnsupported/);
  }
});
