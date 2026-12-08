import { createElement as h, useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import { Pressable, Text, View } from "./primitives";

const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 7 }),
};
afterEach(() => vi.useRealTimers());

async function mount(options: { throwOnFocus?: boolean } = {}) {
  const scene = new RecordingSceneGraph();
  const input = new NativeInput();
  const log: string[] = [];
  const errors: Error[] = [];
  const root = createNativeRoot(scene, {
    viewport: { width: 400, height: 300 },
    input,
    text,
    onError: (error) => errors.push(error),
  });
  function Screen() {
    const [selected, select] = useState(0);
    const [moves, setMoves] = useState(0);
    log.push(`render:${selected}:${moves}`);
    return h(
      View,
      { style: { width: 400, height: 300 } },
      h(Text, { nativeID: "title" }, `Card ${selected}`),
      ...[0, 1, 2].map((index) =>
        h(Pressable, {
          key: index,
          nativeID: `card-${index}`,
          style: { position: "absolute", left: 100 * index, top: 100, width: 80, height: 80 },
          onFocus: () => {
            log.push(`focus:${index}:saw-${selected}`);
            if (options.throwOnFocus && index === 2) throw new Error("handler failed");
            select(index);
            setMoves((value) => value + 1);
          },
          onBlur: () => log.push(`blur:${index}`),
          onPress: () => log.push(`press:${index}:saw-${selected}`),
        }),
      ),
    );
  }
  root.render(h(Screen));
  await root.whenCommitted();
  input.observeFocus("card-0", true);
  await root.whenCommitted();
  log.length = 0;
  scene.operations.length = 0;
  return {
    scene,
    input,
    log,
    errors,
    root,
    observe: (i: number, focused = true) => input.observeFocus(`card-${i}`, focused),
  };
}

it("runs the handlers in the observation's task and renders their updates in the next", async () => {
  vi.useFakeTimers();
  const f = await mount();
  try {
    f.observe(1);
    // Handlers ran, in order, and nothing rendered yet.
    expect(f.log).toEqual(["blur:0", "focus:1:saw-0"]);
    expect(f.input.focusedID).toBe("card-1");
    await vi.advanceTimersByTimeAsync(0);
    // Both handlers' updates were rendered together, once.
    expect(f.log).toEqual(["blur:0", "focus:1:saw-0", "render:1:2"]);
    expect(f.scene.operations.filter((op) => op.field === "text").at(-1)?.value).toBe("Card 1");
    await vi.advanceTimersByTimeAsync(1000);
    expect(f.log).toHaveLength(3);
  } finally {
    f.root.unmount();
    f.input.dispose();
  }
});

it("renders waiting updates before a key's handlers run, so input sees what it used to", async () => {
  vi.useFakeTimers();
  const f = await mount();
  try {
    f.observe(1);
    expect(f.log).toEqual(["blur:0", "focus:1:saw-0"]);
    f.input.dispatch({ key: "select", phase: "down" });
    f.input.dispatch({ key: "select", phase: "up" });
    const expected = ["blur:0", "focus:1:saw-0", "render:1:2", "press:1:saw-1"];
    expect(f.log).toEqual(expected);
    await vi.advanceTimersByTimeAsync(10);
    expect(f.log).toEqual(expected);
  } finally {
    f.root.unmount();
    f.input.dispose();
  }
});

it("renders an earlier task's waiting updates before a later observation's handlers", async () => {
  vi.useFakeTimers();
  const f = await mount();
  try {
    f.observe(1);
    await Promise.resolve();
    f.observe(2);
    expect(f.log).toEqual(["blur:0", "focus:1:saw-0", "render:1:2", "blur:1", "focus:2:saw-1"]);
    await vi.advanceTimersByTimeAsync(0);
    expect(f.log.at(-1)).toBe("render:2:3");
  } finally {
    f.root.unmount();
    f.input.dispose();
  }
});

it("keeps rendering after a deferred observation and when the root retires before its task", async () => {
  vi.useFakeTimers();
  const f = await mount();
  try {
    f.observe(1);
    f.root.unmount();
    f.input.dispose();
    await vi.advanceTimersByTimeAsync(10);
    expect(f.errors).toEqual([]);
  } finally {
    f.root.unmount();
  }
});

const warnings = developmentWarnings();

it("still renders subsequent observations after a focus callback throws", async () => {
  vi.useFakeTimers();
  const f = await mount({ throwOnFocus: true });
  try {
    f.observe(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(f.log.at(-1)).toBe("render:1:2");
    f.observe(2);
    expect(f.log.at(-1)).toBe("focus:2:saw-1");
    expect(f.errors).toEqual([]);
    expect(warnings.count("C07_FOCUS_CALLBACK")).toBe(1);
    await vi.advanceTimersByTimeAsync(0);
    f.observe(0);
    await vi.advanceTimersByTimeAsync(0);
    expect(f.log.at(-1)).toMatch(/^render:0/);
  } finally {
    f.root.unmount();
    f.input.dispose();
  }
});

it("joins the observation of the same native event, but renders first for one from a later task", async () => {
  vi.useFakeTimers();
  const f = await mount();
  try {
    // The blur and the focus of one move arrive together: one render, and the
    // second handler sees the state the first one's render would have changed.
    f.observe(1);
    vi.advanceTimersByTime(1);
    f.observe(2);
    expect(f.log).toEqual(["blur:0", "focus:1:saw-0", "blur:1", "focus:2:saw-0"]);
    await vi.advanceTimersByTimeAsync(0);
    expect(f.log.at(-1)).toBe("render:2:3");
    f.log.length = 0;
    // The microtask that would render the first observation has not run (a
    // slow runtime), but the next one comes from a later task.
    f.observe(0);
    vi.advanceTimersByTime(20);
    f.observe(1);
    expect(f.log).toEqual(["blur:2", "focus:0:saw-2", "render:0:4", "blur:0", "focus:1:saw-0"]);
    await vi.advanceTimersByTimeAsync(0);
    expect(f.log.at(-1)).toBe("render:1:5");
  } finally {
    f.root.unmount();
    f.input.dispose();
  }
});
