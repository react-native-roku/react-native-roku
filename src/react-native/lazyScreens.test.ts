import { createElement, lazy, Suspense, useState, type ComponentType } from "react";
import { expect, it } from "vitest";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import { Pressable, Text } from "./primitives";
import type { TextMetricProvider } from "../layout/textLayout";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";

const text: TextMetricProvider = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 7 }),
};
type Screen = ComponentType<{ readonly onOpen: (next: number) => void }>;

it("a screen loaded with React.lazy takes Select after Suspense shows it", async () => {
  const scene = new RecordingSceneGraph(),
    input = new NativeInput();
  const root = createNativeRoot(scene, { viewport: { width: 800, height: 600 }, text, input });
  const events: string[] = [];
  const resolvers: Array<() => void> = [];
  const screen = (n: number) =>
    lazy(
      () =>
        new Promise<{ default: Screen }>((resolve) => {
          resolvers[n] = () =>
            resolve({
              default: ({ onOpen }) =>
                createElement(
                  Pressable,
                  {
                    nativeID: "open",
                    hasTVPreferredFocus: true,
                    style: { width: 100, height: 40 },
                    onPress: () => {
                      events.push(`press ${n}`);
                      onOpen(n + 1);
                    },
                  },
                  createElement(Text, {}, `Screen ${n}`),
                ),
            });
        }),
    );
  const screens = [screen(0), screen(1), screen(2), screen(3)];
  function App() {
    const [index, setIndex] = useState(0);
    const Current = screens[index]!;
    return createElement(
      Suspense,
      { fallback: createElement(Text, {}, "Loading") },
      createElement(Current, { onOpen: setIndex }),
    );
  }
  const labels = () => {
    const out: string[] = [];
    // Text the viewer sees: a hidden group hides everything under it.
    const walk = (node: { fields: Record<string, unknown>; children: readonly unknown[] }) => {
      if (node.fields.visible === false) return;
      if (typeof node.fields.text === "string") out.push(node.fields.text);
      for (const child of node.children) walk(child as never);
    };
    walk(scene.root as never);
    return out;
  };
  // React reveals content that replaces a fallback after up to 300 ms.
  type Node = { fields: Record<string, unknown>; children: readonly Node[] };
  const find = (id: string, node = scene.root as unknown as Node): Node | undefined =>
    node.fields.id === id ? node : node.children.map((child) => find(id, child)).find(Boolean);
  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve, 350));
    for (let index = 0; index < 5; index++) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      await root.whenCommitted();
    }
  };
  const press = () => {
    input.dispatch({ key: "select", phase: "down" });
    input.dispatch({ key: "select", phase: "up" });
  };
  root.render(createElement(App));
  await settle();
  expect(labels()).toEqual(["Loading"]);
  for (const n of [0, 1, 2]) {
    resolvers[n]!();
    await settle();
    expect(labels()).toEqual([`Screen ${n}`]);
    // The new screen's button asks for focus; the device then reports it.
    const button = find("open");
    expect(button?.fields.gainFocus).toBe(true);
    scene.emit(button as never, "focusedChild", "open");
    expect(input.focusedID).toBe("open");
    press();
    await settle();
    expect(events.at(-1)).toBe(`press ${n}`);
    // While the next screen loads, Suspense hides this one: Select must not
    // reach its button, even though the device may still report it focused.
    expect(labels()).toEqual(["Loading"]);
    press();
    await settle();
    expect(events.filter((event) => event === `press ${n}`)).toHaveLength(1);
  }
  root.unmount();
  input.dispose();
});
