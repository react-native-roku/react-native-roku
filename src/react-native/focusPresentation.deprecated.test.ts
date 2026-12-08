import { createElement as h } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

// The warning is once per page load, so each test loads its own copy of the
// renderer.
const dev = globalThis as { __DEV__?: boolean };
beforeEach(() => vi.resetModules());
afterEach(() => {
  delete dev.__DEV__;
  vi.restoreAllMocks();
});

async function mount(props: (index: number) => Record<string, unknown>, count = 2) {
  const { RecordingSceneGraph } = await import("../testing/RecordingSceneGraph");
  const { createNativeRoot } = await import("./createNativeRoot");
  const { NativeInput } = await import("./NativeInput");
  const { Pressable, View } = await import("./primitives");
  const scene = new RecordingSceneGraph();
  const input = new NativeInput();
  const root = createNativeRoot(scene, {
    viewport: { width: 400, height: 200 },
    input,
    text: {
      prepare() {},
      metrics: () => ({ lineHeight: 20, width: (text: string) => text.length * 7 }),
    },
  });
  root.render(
    h(
      View,
      { style: { width: 400, height: 200 } },
      ...Array.from({ length: count }, (_, index) =>
        h(Pressable, {
          key: index,
          nativeID: `card-${index}`,
          style: { width: 100, height: 50, backgroundColor: "#303040" },
          ...props(index),
        }),
      ),
    ),
  );
  await root.whenCommitted();
  return () => {
    root.unmount();
    input.dispose();
  };
}

const presentation = { label: { nativeID: "title", text: "x" } };

it("warns once in a development build, whatever the number of Pressables", async () => {
  dev.__DEV__ = true;
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const dispose = await mount(() => ({ unstable_tvFocusPresentation: presentation }), 3);
  expect(warn).toHaveBeenCalledTimes(1);
  expect(String(warn.mock.calls[0])).toContain("tvFocusPresentation");
  dispose();
});

it("does not warn in a production build or for the stable name", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const first = await mount(() => ({ unstable_tvFocusPresentation: presentation }));
  first();
  vi.resetModules();
  dev.__DEV__ = true;
  const second = await mount(() => ({ tvFocusPresentation: presentation }));
  second();
  expect(warn).not.toHaveBeenCalled();
});

it("does not warn when the deprecated name is present but undefined", async () => {
  dev.__DEV__ = true;
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const dispose = await mount(() => ({
    tvFocusPresentation: presentation,
    unstable_tvFocusPresentation: undefined,
  }));
  dispose();
  expect(warn).not.toHaveBeenCalled();
});
