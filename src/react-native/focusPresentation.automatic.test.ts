import fc from "fast-check";
import { createElement as h, useState, type ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { RokuKeySession } from "../services/RokuKeySession";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import { Pressable, Text, View, type PressableState } from "./primitives";

const normal = "0x1C2A38FF";
const highlight = "0x87CEFAFF";
const columns = 6;
const count = 24;

type Variant = "color" | "size" | "border" | "scale" | "opacity" | "hovered";
type Direction = "left" | "right" | "up" | "down";

interface Options {
  /** Which style function the cards use. */
  variant?: Variant;
  /** Reads `hovered`, which keeps a card out of automatic presentation. */
  optOut?: boolean;
  /** One function per card for the whole run instead of a new one per render. */
  stable?: boolean;
  /** Pass the explicit presentation prop with these colors. */
  explicit?: { focusedColor: string; restingColor: string; title: boolean };
  /** Keep the app's own focus handler from selecting the focused card. */
  ignoreFocus?: boolean;
}

async function mountCatalog({
  variant = "color",
  optOut = false,
  stable = false,
  explicit,
  ignoreFocus = false,
}: Options = {}) {
  const scene = new RecordingSceneGraph();
  const input = new NativeInput();
  const font = scene.create("font");
  const text = {
    prepare() {},
    font: () => font,
    preparedFieldFont: () => font,
    readRetainedFontLineHeight: () => 20,
    metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 7 }),
  };
  const root = createNativeRoot(scene, { viewport: { width: 700, height: 400 }, input, text });
  let calls = 0;
  let highlightNow = highlight;
  let restingNow = normal;
  const focused: number[] = [];
  const styleFor = (index: number) => (state: PressableState) => {
    calls++;
    if (optOut || variant === "hovered") void state.hovered;
    const base = {
      position: "absolute" as const,
      left: 10 + (index % columns) * 110,
      top: 60 + Math.floor(index / columns) * 80,
      width: 100,
      height: 60,
      backgroundColor: state.focused ? highlightNow : restingNow,
    };
    switch (variant) {
      case "size":
        return { ...base, width: state.focused ? 108 : 100 };
      case "border":
        return { ...base, borderWidth: state.focused ? 2 : 0, borderColor: "#FFFFFF" };
      case "scale":
        return { ...base, transform: [{ scale: state.focused ? 1.1 : 1 }] };
      case "opacity":
        return { ...base, opacity: state.focused ? 1 : 0.8 };
      default:
        return { ...base, transform: [{ scale: 1 }] };
    }
  };
  const stableStyles = Array.from({ length: count }, (_, index) => styleFor(index));
  const titleFor = (index: number) => `Card ${index + 1}`;
  function Catalog() {
    const [active, select] = useState(0);
    const cards: ReactNode[] = [];
    for (let index = 0; index < count; index++)
      cards.push(
        h(Pressable, {
          key: index,
          nativeID: `card-${index}`,
          style: stable ? stableStyles[index] : styleFor(index),
          unstable_tvFocusPresentation: explicit
            ? {
                focusedColor: explicit.focusedColor,
                restingColor: explicit.restingColor,
                label: explicit.title ? { nativeID: "title", text: titleFor(index) } : undefined,
              }
            : undefined,
          onFocus: () => {
            focused.push(index);
            if (!ignoreFocus) select(index);
          },
        }),
      );
    return h(
      View,
      { style: { width: 700, height: 400 } },
      h(Text, { nativeID: "title", style: { width: 300, height: 32 } }, titleFor(active)),
      ...cards,
    );
  }
  const node = (id: string) => [...scene.nodes.values()].find((native) => native.fields.id === id)!;
  const background = (index: number) => node(`card-${index}`).children[0];
  const observe = (index: number) =>
    scene.emit(node(`card-${index}`), "focusedChild", `card-${index}`);
  const keys = new RokuKeySession();
  const press = (key: Direction) => {
    // A move past the edge of the grid is not handled.
    keys.handle(key, true, (event) => input.dispatch(event));
    keys.handle(key, false, (event) => input.dispatch(event));
  };
  const requests = () =>
    scene.operations
      .filter(({ field, value }) => field === "gainFocus" && value === true)
      .map(({ node: ref }) => scene.nodes.get(ref)?.fields.id as string);
  root.render(h(Catalog));
  await root.whenCommitted();
  observe(0);
  await root.whenCommitted();
  focused.length = 0;
  scene.operations.length = 0;
  return {
    scene,
    input,
    focused,
    node,
    background,
    observe,
    press,
    requests,
    titleFor,
    calls: () => calls,
    async recolor(focusedColor: string, restingColor: string) {
      highlightNow = focusedColor;
      restingNow = restingColor;
      root.render(h(Catalog));
      await root.whenCommitted();
    },
    committed: root.whenCommitted,
    dispose() {
      root.unmount();
      input.dispose();
    },
  };
}

type Catalog = Awaited<ReturnType<typeof mountCatalog>>;

// Generated identities differ between roots, so compare the trees by shape.
const shapeOf = (catalog: Catalog) =>
  JSON.stringify(catalog.scene.snapshot()).replace(/_roku-r_\w+_/g, "generated");

const operationsOf = (catalog: Catalog) =>
  catalog.scene.operations.map(({ node, field, value }) => [node, field, value]);

it("presents both highlight colors in the same batch as gainFocus", async () => {
  const catalog = await mountCatalog();
  try {
    const { scene } = catalog;
    const before = scene.hostCommits;
    catalog.press("right");
    expect(scene.hostCommits - before).toBe(1);
    expect(operationsOf(catalog)).toEqual([
      [catalog.background(0).id, "color", normal],
      [catalog.background(1).id, "color", highlight],
      [catalog.node("card-1").id, "gainFocus", true],
    ]);
    // The title belongs to the application, so it waits for React.
    expect(catalog.node("title").fields.text).toBe("Card 1");
    expect(catalog.focused).toEqual([]);
    scene.operations.length = 0;
    catalog.observe(1);
    await catalog.committed();
    expect(catalog.focused).toEqual([1]);
    expect(catalog.node("title").fields.text).toBe("Card 2");
    expect(catalog.background(1).fields.color).toBe(highlight);
    expect(catalog.background(0).fields.color).toBe(normal);
    // The colors were already native, so the commit does not write them again.
    expect(scene.operations.filter(({ field }) => field === "color")).toEqual([]);
  } finally {
    catalog.dispose();
  }
});

it("presents vertical moves between rows", async () => {
  const catalog = await mountCatalog();
  try {
    catalog.press("down");
    expect(catalog.requests()).toEqual([`card-${columns}`]);
    expect(catalog.scene.operations.map(({ field }) => field)).toEqual([
      "color",
      "color",
      "gainFocus",
    ]);
  } finally {
    catalog.dispose();
  }
});

const moves = fc.array(fc.constantFrom<Direction>("left", "right", "up", "down"), {
  minLength: 1,
  maxLength: 14,
});

it("ends every random move with the same fields as the path without presentation", async () => {
  let totalPresented = 0;
  await fc.assert(
    fc.asyncProperty(moves, fc.boolean(), async (sequence, ignoreFocus) => {
      const automatic = await mountCatalog({ ignoreFocus });
      const reference = await mountCatalog({ ignoreFocus, optOut: true });
      try {
        let presented = 0;
        for (const direction of sequence) {
          automatic.scene.operations.length = 0;
          reference.scene.operations.length = 0;
          automatic.press(direction);
          reference.press(direction);
          const [target] = automatic.requests();
          expect(automatic.requests()).toEqual(reference.requests());
          // Only the automatic path presents a color before React renders.
          expect(reference.scene.operations.map(({ field }) => field)).not.toContain("color");
          if (!target) continue;
          presented += automatic.scene.operations.filter(({ field }) => field === "color").length;
          const index = Number(target.slice(5));
          automatic.observe(index);
          reference.observe(index);
          await automatic.committed();
          await reference.committed();
          expect(shapeOf(automatic)).toEqual(shapeOf(reference));
          expect(automatic.focused).toEqual(reference.focused);
        }
        expect(presented % 2).toBe(0);
        totalPresented += presented;
      } finally {
        automatic.dispose();
        reference.dispose();
      }
    }),
    { numRuns: 25 },
  );
  expect(totalPresented).toBeGreaterThan(0);
});

it("lets the commit correct a presentation that the application's focus handler contradicts", async () => {
  const catalog = await mountCatalog({ ignoreFocus: true });
  try {
    catalog.press("right");
    expect(catalog.background(1).fields.color).toBe(highlight);
    catalog.observe(1);
    await catalog.committed();
    // The cards render from their own focus state, which does follow native focus.
    expect(catalog.background(1).fields.color).toBe(highlight);
    expect(catalog.background(0).fields.color).toBe(normal);
    expect(catalog.node("title").fields.text).toBe("Card 1");
  } finally {
    catalog.dispose();
  }
});

it("rolls the presentation back when native focus is refused", async () => {
  const catalog = await mountCatalog();
  vi.useFakeTimers();
  try {
    catalog.press("right");
    expect(catalog.background(1).fields.color).toBe(highlight);
    expect(catalog.background(0).fields.color).toBe(normal);
    await vi.advanceTimersByTimeAsync(300);
    await catalog.committed();
    expect(catalog.background(0).fields.color).toBe(highlight);
    expect(catalog.background(1).fields.color).toBe(normal);
    expect(catalog.focused).toEqual([]);
    expect(catalog.node("title").fields.text).toBe("Card 1");
  } finally {
    catalog.dispose();
    vi.useRealTimers();
  }
});

it("prefers the explicit presentation prop and does not ask the style function", async () => {
  const other = "0x445566FF";
  const catalog = await mountCatalog({
    explicit: { focusedColor: highlight, restingColor: normal, title: true },
  });
  try {
    const calls = catalog.calls();
    catalog.press("right");
    expect(catalog.calls()).toBe(calls);
    expect(operationsOf(catalog)).toEqual([
      [catalog.background(0).id, "color", normal],
      [catalog.background(1).id, "color", highlight],
      [catalog.node("title").id, "text", "Card 2"],
      [catalog.node("card-1").id, "gainFocus", true],
    ]);
  } finally {
    catalog.dispose();
  }
  // Explicit colors that disagree with what the style renders are not presented.
  const mismatch = await mountCatalog({
    explicit: { focusedColor: other, restingColor: normal, title: false },
  });
  try {
    mismatch.press("right");
    expect(mismatch.scene.operations.map(({ field }) => field)).toEqual(["gainFocus"]);
  } finally {
    mismatch.dispose();
  }
});

it.each<Variant>(["size", "border", "scale", "opacity", "hovered"])(
  "does not present when the style also changes %s",
  async (variant) => {
    const catalog = await mountCatalog({ variant });
    try {
      catalog.press("right");
      expect(catalog.scene.operations.map(({ field }) => field)).toEqual(["gainFocus"]);
      catalog.observe(1);
      await catalog.committed();
      expect(catalog.background(1).fields.color).toBe(highlight);
      expect(catalog.background(0).fields.color).toBe(normal);
    } finally {
      catalog.dispose();
    }
  },
);

it("does not present a card that has no resting background", async () => {
  const scene = new RecordingSceneGraph();
  const input = new NativeInput();
  const font = scene.create("font");
  const text = {
    prepare() {},
    font: () => font,
    preparedFieldFont: () => font,
    readRetainedFontLineHeight: () => 20,
    metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 7 }),
  };
  const root = createNativeRoot(scene, { viewport: { width: 400, height: 200 }, input, text });
  const cards = [0, 1].map((index) =>
    h(Pressable, {
      key: index,
      nativeID: `card-${index}`,
      // The resting card has no background to restore.
      style: ({ focused }: PressableState) => ({
        position: "absolute",
        left: index * 120,
        top: 0,
        width: 100,
        height: 60,
        backgroundColor: focused ? highlight : undefined,
      }),
    }),
  );
  root.render(h(View, { style: { width: 400, height: 200 } }, ...cards));
  await root.whenCommitted();
  const first = [...scene.nodes.values()].find((native) => native.fields.id === "card-0")!;
  scene.emit(first, "focusedChild", "card-0");
  await root.whenCommitted();
  scene.operations.length = 0;
  const keys = new RokuKeySession();
  keys.handle("right", true, (event) => input.dispatch(event));
  keys.handle("right", false, (event) => input.dispatch(event));
  expect(scene.operations.map(({ field }) => field)).toEqual(["gainFocus"]);
  root.unmount();
  input.dispose();
});

it("calls a style function only until a card's answer is known", async () => {
  const perMove = async (options: Options) => {
    const catalog = await mountCatalog(options);
    try {
      const rows: Array<{ press: number; render: number }> = [];
      for (const [direction, index] of [
        ["right", 1],
        ["right", 2],
        ["left", 1],
        ["left", 0],
        ["right", 1],
      ] as const) {
        const start = catalog.calls();
        catalog.press(direction);
        const afterPress = catalog.calls();
        catalog.observe(index);
        await catalog.committed();
        rows.push({ press: afterPress - start, render: catalog.calls() - afterPress });
      }
      return rows;
    } finally {
      catalog.dispose();
    }
  };
  const inline = await perMove({});
  const stable = await perMove({ stable: true });
  const size = await perMove({ variant: "size" });
  const reference = await perMove({ optOut: true });
  // Every move already rendered all 24 cards because the parent holds the selection.
  for (const rows of [inline, stable, size, reference])
    expect(rows.map((row) => row.render)).toEqual(Array(5).fill(count));
  // Each card is asked once, when it first takes part in a move. A card that
  // renders the same style again (a new inline function every render) is not
  // asked again, and neither is a stable function.
  expect(inline.map((row) => row.press)).toEqual([2, 1, 0, 0, 0]);
  expect(stable.map((row) => row.press)).toEqual([2, 1, 0, 0, 0]);
  // A style that never qualifies is learned the same way. Only the source is
  // asked, since a move needs both cards to qualify.
  expect(size.map((row) => row.press)).toEqual([1, 1, 1, 0, 0]);
  // A function that reads `hovered` is given up on after its first answer. Only
  // the source is asked, since a move needs both cards to qualify.
  expect(reference.map((row) => row.press)).toEqual([1, 1, 1, 0, 0]);
});

it("asks the style function again when a card renders a different style", async () => {
  const catalog = await mountCatalog();
  const other = "0x445566FF";
  const dim = "0x112233FF";
  try {
    catalog.press("right");
    catalog.observe(1);
    await catalog.committed();
    catalog.press("left");
    catalog.observe(0);
    await catalog.committed();
    // The application changes its highlight color. Cards render the new style,
    // which no longer equals what the answer was derived from.
    await catalog.recolor(other, dim);
    catalog.scene.operations.length = 0;
    catalog.press("right");
    expect(catalog.background(1).fields.color).toBe(other);
    expect(catalog.background(0).fields.color).toBe(dim);
    catalog.observe(1);
    await catalog.committed();
    expect(catalog.background(1).fields.color).toBe(other);
  } finally {
    catalog.dispose();
  }
});
