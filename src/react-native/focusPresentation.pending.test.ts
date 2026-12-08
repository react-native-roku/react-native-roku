import { createElement as h, useState } from "react";
import { expect, it, vi } from "vitest";
import { RokuKeySession } from "../services/RokuKeySession";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import { Pressable, Text, View, type PressableState } from "./primitives";

const normal = "0x1C2A38FF";
const highlight = "0x87CEFAFF";

/** Four cards and a title. A title whose font size is 21 needs a font that the
 * test releases by hand, which keeps the commit that shows it unfinished. */
async function mountShelf() {
  const scene = new RecordingSceneGraph();
  const input = new NativeInput();
  const font = scene.create("font");
  let release: (() => void) | undefined;
  const slowFont = new Promise<void>((resolve) => (release = resolve));
  const prepared: number[] = [];
  const text = {
    prepare(style: { fontSize?: unknown }) {
      prepared.push(Number(style.fontSize));
      return style.fontSize === 21 ? slowFont : undefined;
    },
    font: () => font,
    preparedFieldFont: () => font,
    readRetainedFontLineHeight: () => 20,
    metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 7 }),
  };
  const root = createNativeRoot(scene, { viewport: { width: 600, height: 300 }, input, text });
  let styleCalls = 0;
  function Shelf() {
    const [selected, select] = useState(0);
    return h(
      View,
      { style: { width: 600, height: 300 } },
      h(
        Text,
        { nativeID: "title", style: { width: 200, height: 32, fontSize: selected ? 21 : 20 } },
        `Card ${selected + 1}`,
      ),
      ...[0, 1, 2, 3].map((index) =>
        h(Pressable, {
          key: index,
          nativeID: `card-${index}`,
          style: (state: PressableState) => {
            styleCalls++;
            return {
              position: "absolute",
              width: 120,
              height: 70,
              left: 140 * index,
              top: 150,
              backgroundColor: state.focused ? highlight : normal,
            };
          },
          onFocus: () => select(index),
        }),
      ),
    );
  }
  const node = (id: string) => [...scene.nodes.values()].find((native) => native.fields.id === id)!;
  const color = (index: number) => node(`card-${index}`).children[0].fields.color;
  const observe = (index: number) =>
    scene.emit(node(`card-${index}`), "focusedChild", `card-${index}`);
  const keys = new RokuKeySession();
  const press = (key: "right" | "left") => {
    keys.handle(key, true, (event) => input.dispatch(event));
    keys.handle(key, false, (event) => input.dispatch(event));
  };
  root.render(h(Shelf));
  await root.whenCommitted();
  observe(0);
  await root.whenCommitted();
  scene.operations.length = 0;
  return {
    scene,
    prepared,
    color,
    observe,
    press,
    node,
    styleCalls: () => styleCalls,
    release: () => release?.(),
    committed: root.whenCommitted,
    dispose() {
      root.unmount();
      input.dispose();
    },
  };
}

it("does not start a second full commit while the observed focus is still being prepared", async () => {
  const shelf = await mountShelf();
  vi.useFakeTimers();
  try {
    shelf.press("right");
    expect(shelf.color(1)).toBe(highlight);
    await vi.advanceTimersByTimeAsync(50);
    // The device reports focus, and React's commit waits for the title's font.
    shelf.observe(1);
    await vi.advanceTimersByTimeAsync(0);
    const before = shelf.prepared.filter((size) => size === 21).length;
    if (process.env.RNR_TEST_ENGINE === "direct") {
      expect(before).toBe(0);
      expect(shelf.node("title").fields.text).toBe("Card 2");
      expect(shelf.color(1)).toBe(highlight);
    } else expect(before).toBeGreaterThan(0);
    await vi.advanceTimersByTimeAsync(400);
    // The presentation's own 250 ms timer must leave that commit alone. A second
    // commit would prepare the font again and supersede the first one.
    expect(shelf.prepared.filter((size) => size === 21).length).toBe(before);
    shelf.release();
    await vi.advanceTimersByTimeAsync(0);
    await shelf.committed();
    expect(shelf.node("title").fields.text).toBe("Card 2");
    expect(shelf.color(1)).toBe(highlight);
    expect(shelf.color(0)).toBe(normal);
  } finally {
    shelf.dispose();
    vi.useRealTimers();
  }
});

it("keeps the presented highlight until the input gives up on the focus request", async () => {
  const shelf = await mountShelf();
  vi.useFakeTimers();
  try {
    shelf.press("right");
    await vi.advanceTimersByTimeAsync(251);
    // The input still waits for the device here, so nothing is rolled back yet.
    expect(shelf.color(1)).toBe(highlight);
    expect(shelf.color(0)).toBe(normal);
    await vi.advanceTimersByTimeAsync(100);
    await shelf.committed();
    expect(shelf.color(1)).toBe(normal);
    expect(shelf.color(0)).toBe(highlight);
  } finally {
    shelf.dispose();
    vi.useRealTimers();
  }
});

it("asks no style function for a move that is declined because a commit is unfinished", async () => {
  const quiet = await mountShelf();
  const queued = await mountShelf();
  try {
    // Same observation with and without a second key waiting behind the first.
    quiet.press("right");
    queued.press("right");
    queued.press("right");
    const quietBefore = quiet.styleCalls();
    const queuedBefore = queued.styleCalls();
    quiet.observe(1);
    queued.observe(1);
    // The observation's React render is unfinished while the second key replays,
    // so that move is not presented and nothing derives its colors.
    expect(queued.styleCalls() - queuedBefore).toBe(quiet.styleCalls() - quietBefore);
  } finally {
    quiet.dispose();
    queued.dispose();
  }
});
