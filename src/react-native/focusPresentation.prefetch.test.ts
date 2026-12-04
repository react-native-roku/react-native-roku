import { createElement as h, useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ParagraphLayoutCache } from "../layout/paragraphCache";
import { RokuKeySession } from "../services/RokuKeySession";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import { Pressable, Text, View } from "./primitives";
import { prefetchSettleDelay, prefetchSliceDelay } from "./root/labelPrefetch";

const normal = "0x1C2A38FF";
const highlight = "0x87CEFAFF";
const unit = " with longer text";
// Titles of 28 characters or more wrap in the 200 wide title.
const titleOf = (index: number) => `Card ${index + 1}${unit.repeat(2 + index)}`;

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** A 3 by 3 grid of cards that each present their own title in one shared
 * title label, with a text engine that counts native width reads and a
 * paragraph cache like the device's. */
async function mountGrid({ optIn = true }: { optIn?: boolean } = {}) {
  const scene = new RecordingSceneGraph();
  const input = new NativeInput();
  const font = scene.create("font");
  const paragraphs = new ParagraphLayoutCache();
  const counts = { widthReads: 0, stores: 0 };
  const store = paragraphs.store.bind(paragraphs);
  vi.spyOn(paragraphs, "store").mockImplementation((...args) => {
    counts.stores++;
    return store(...args);
  });
  let release: (() => void) | undefined;
  let slowPreparations = 0;
  const slowFont = new Promise<void>((resolve) => (release = resolve));
  const text = {
    prepare: (style: { fontSize?: unknown }) => {
      if (style.fontSize === 21) {
        slowPreparations++;
        return slowFont;
      }
    },
    font: () => font,
    preparedFieldFont: () => font,
    readRetainedFontLineHeight: () => 20,
    metrics: () => ({
      lineHeight: 20,
      paragraphs,
      width: (value: string) => (counts.widthReads++, value.length * 7),
    }),
  };
  const root = createNativeRoot(scene, { viewport: { width: 600, height: 400 }, input, text });
  let setBig: ((value: boolean) => void) | undefined;
  function Grid() {
    const [selected, select] = useState(0);
    const [big, setBigState] = useState(false);
    setBig = setBigState;
    return h(
      View,
      { style: { width: 600, height: 400 } },
      h(Text, { nativeID: "title", style: { width: 200 } }, titleOf(selected)),
      h(
        Text,
        { style: { position: "absolute", width: 50, height: 20, fontSize: big ? 21 : 20 } },
        "big",
      ),
      ...Array.from({ length: 9 }, (_, index) =>
        h(Pressable, {
          key: index,
          nativeID: `card-${index}`,
          style: ({ focused }: { focused: boolean }) => ({
            position: "absolute",
            width: 120,
            height: 70,
            left: 140 * (index % 3),
            top: 100 + 90 * Math.floor(index / 3),
            backgroundColor: focused ? highlight : normal,
          }),
          tvFocusPresentation: optIn
            ? {
                restingColor: normal,
                focusedColor: highlight,
                label: { nativeID: "title", text: titleOf(index) },
              }
            : undefined,
          onFocus: () => select(index),
        }),
      ),
    );
  }
  const node = (id: string) => [...scene.nodes.values()].find((native) => native.fields.id === id)!;
  const observe = (index: number) =>
    scene.emit(node(`card-${index}`), "focusedChild", `card-${index}`);
  const keys = new RokuKeySession();
  const send = (key: "up" | "down" | "left" | "right", down: boolean) =>
    keys.handle(key, down, (event) => input.dispatch(event));
  const press = (key: "up" | "down" | "left" | "right") => {
    send(key, true);
    send(key, false);
  };
  root.render(h(Grid));
  await root.whenCommitted();
  return {
    scene,
    input,
    counts,
    node,
    observe,
    press,
    send,
    root,
    big: (value: boolean) => root.runSync(() => setBig?.(value)),
    release: () => release?.(),
    slowPreparations: () => slowPreparations,
    committed: root.whenCommitted,
    requests: () =>
      scene.operations
        .filter(({ field, value }) => field === "gainFocus" && value === true)
        .map(({ node }) => scene.nodes.get(node)?.fields.id),
    dispose() {
      root.unmount();
      input.dispose();
    },
  };
}

/** The title's native text on one line. */
const titleText = (grid: Awaited<ReturnType<typeof mountGrid>>) =>
  String(grid.node("title").fields.text).replaceAll("\n", " ");

/** Focus card `index` as the device would, and let React's commit finish. */
async function focus(grid: Awaited<ReturnType<typeof mountGrid>>, index: number) {
  grid.observe(index);
  await grid.committed();
}

it("lays out each neighbour's title once in idle time after focus settles, one per turn", async () => {
  const grid = await mountGrid();
  try {
    // Card 4 is in the middle: four neighbours.
    await focus(grid, 4);
    grid.scene.operations.length = 0;
    const commits = grid.scene.hostCommits;
    const before = { ...grid.counts };
    // Nothing runs before the quiet period ends.
    await vi.advanceTimersByTimeAsync(prefetchSettleDelay - 1);
    expect(grid.counts).toEqual(before);
    const stores: number[] = [];
    await vi.advanceTimersByTimeAsync(1);
    stores.push(grid.counts.stores - before.stores);
    for (let turn = 0; turn < 3; turn++) {
      await vi.advanceTimersByTimeAsync(prefetchSliceDelay);
      stores.push(grid.counts.stores - before.stores);
    }
    // One neighbour per turn, and then no more.
    expect(stores).toEqual([1, 2, 3, 4]);
    await vi.advanceTimersByTimeAsync(2000);
    expect(grid.counts.stores - before.stores).toBe(4);
    // Prefetching reads widths but writes nothing and moves no focus.
    expect(grid.counts.widthReads).toBeGreaterThan(before.widthReads);
    expect(grid.scene.operations).toEqual([]);
    expect(grid.scene.hostCommits).toBe(commits);
    expect(grid.input.focusedID).toBe("card-4");
    expect(grid.input.focusRequestPending).toBe(false);
  } finally {
    grid.dispose();
  }
});

it("finds every neighbour's title in the cache when the next key arrives", async () => {
  const grid = await mountGrid();
  try {
    await focus(grid, 4);
    await vi.advanceTimersByTimeAsync(500);
    for (const [key, target] of [
      ["right", "card-5"],
      ["down", "card-7"],
      ["left", "card-3"],
      ["up", "card-1"],
    ] as const) {
      // Start each key from card 4 again.
      grid.scene.operations.length = 0;
      grid.counts.stores = 0;
      grid.counts.widthReads = 0;
      grid.press(key);
      expect(grid.requests(), key).toEqual([target]);
      // The title was written with the key, from the cache.
      const index = Number(target.slice(5));
      expect(
        grid.scene.operations.some(({ field }) => field === "text"),
        key,
      ).toBe(true);
      expect(titleText(grid), key).toBe(titleOf(index));
      expect(grid.counts.stores, key).toBe(0);
      expect(grid.counts.widthReads, key).toBe(0);
      // Move back so the next key starts from card 4.
      await focus(grid, index);
      await focus(grid, 4);
      await vi.advanceTimersByTimeAsync(500);
    }
  } finally {
    grid.dispose();
  }
});

it("skips titles that are already cached when it visits their cards", async () => {
  const grid = await mountGrid();
  try {
    await focus(grid, 4);
    await vi.advanceTimersByTimeAsync(500);
    const before = grid.counts.stores;
    // Card 5's neighbours are 2, 8, 4 (cached) and none to the right.
    await focus(grid, 5);
    await vi.advanceTimersByTimeAsync(500);
    expect(grid.counts.stores - before).toBe(2);
  } finally {
    grid.dispose();
  }
});

it("cancels at once on a key and lets the key be handled without waiting", async () => {
  const grid = await mountGrid();
  try {
    await focus(grid, 4);
    grid.scene.operations.length = 0;
    const before = { ...grid.counts };
    await vi.advanceTimersByTimeAsync(prefetchSettleDelay);
    // Card 5 is laid out; the other three neighbours are still waiting.
    expect(grid.counts.stores - before.stores).toBe(1);
    // Card 7's title is not in the cache. The key presents it immediately,
    // within this synchronous call, and starts no idle work of its own.
    grid.press("down");
    expect(grid.requests()).toEqual(["card-7"]);
    expect(titleText(grid)).toBe(titleOf(7));
    expect(grid.counts.stores - before.stores).toBe(2);
    expect(grid.input.focusedID).toBe("card-4");
    // Nothing else is laid out while the move waits for the device, even
    // though the old card's neighbours were not finished.
    await vi.advanceTimersByTimeAsync(100);
    expect(grid.counts.stores - before.stores).toBe(2);
  } finally {
    grid.dispose();
  }
});

it("cancels on a key that moves nothing, and on a held press", async () => {
  const grid = await mountGrid();
  try {
    await focus(grid, 0);
    const before = grid.counts.stores;
    await vi.advanceTimersByTimeAsync(prefetchSettleDelay);
    expect(grid.counts.stores - before).toBe(1);
    // Nothing is above card 0, so the key is unhandled and moves nothing.
    expect(grid.send("up", true)).toBe(false);
    await vi.advanceTimersByTimeAsync(500);
    expect(grid.counts.stores - before).toBe(1);
    grid.send("up", false);
    // Observed focus changes arm it again for the new card.
    await focus(grid, 1);
    await vi.advanceTimersByTimeAsync(500);
    expect(grid.counts.stores - before).toBeGreaterThan(1);
  } finally {
    grid.dispose();
  }
});

it("does not run while a commit is being prepared, and resumes after it", async () => {
  const grid = await mountGrid();
  try {
    await focus(grid, 4);
    const base = grid.counts.stores;
    await vi.advanceTimersByTimeAsync(prefetchSettleDelay);
    const before = grid.counts.stores;
    expect(before - base).toBe(1);
    // A commit that waits for a font is cancelled and supersedes the plan.
    grid.big(true);
    await vi.advanceTimersByTimeAsync(1000);
    if (process.env.RNR_TEST_ENGINE === "direct") {
      // The new point size is committed synchronously from packaged metrics.
      // Each of the four neighbours can warm its title under that publication.
      expect(grid.slowPreparations()).toBe(0);
      expect(grid.counts.stores - before).toBe(4);
      const complete = grid.counts.stores;
      grid.release();
      await grid.committed();
      await vi.advanceTimersByTimeAsync(1000);
      expect(grid.counts.stores).toBe(complete);
      expect(grid.input.focusedID).toBe("card-4");
      return;
    }
    expect(grid.counts.stores).toBe(before);
    grid.release();
    await vi.advanceTimersByTimeAsync(0);
    await grid.committed();
    // The finished commit has no retained placements yet, so a key could not
    // present a title either. The next ordinary commit restores them.
    const unretained = grid.counts.stores;
    await vi.advanceTimersByTimeAsync(1000);
    expect(grid.counts.stores).toBe(unretained);
    grid.big(false);
    await grid.committed();
    const restored = grid.counts.stores;
    await vi.advanceTimersByTimeAsync(1000);
    // That commit published, so the neighbours that were left are laid out
    // (card 5's title is already cached).
    expect(grid.counts.stores - restored).toBe(3);
  } finally {
    grid.dispose();
  }
});

it("never prefetches for cards that do not present a title", async () => {
  const grid = await mountGrid({ optIn: false });
  try {
    await focus(grid, 4);
    const before = { ...grid.counts };
    await vi.advanceTimersByTimeAsync(2000);
    expect(grid.counts).toEqual(before);
  } finally {
    grid.dispose();
  }
});

it("stops on unmount and leaves no timer behind", async () => {
  const grid = await mountGrid();
  await focus(grid, 4);
  await vi.advanceTimersByTimeAsync(prefetchSettleDelay);
  const before = grid.counts.stores;
  grid.dispose();
  expect(vi.getTimerCount()).toBe(0);
  await vi.advanceTimersByTimeAsync(2000);
  expect(grid.counts.stores).toBe(before);
});
