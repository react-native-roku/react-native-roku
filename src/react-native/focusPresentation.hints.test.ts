import { createElement as h, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { RokuKeySession } from "../services/RokuKeySession";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import { Pressable, Text, View } from "./primitives";
import { resetFocusHintsForTests } from "./root/focusHints";

// Start each test with a fresh page's hint budget. The renderer reads __DEV__
// when a move happens.
const dev = globalThis as { __DEV__?: boolean };
beforeEach(resetFocusHintsForTests);
afterEach(() => {
  delete dev.__DEV__;
  vi.restoreAllMocks();
});

type Style = (state: { focused: boolean; hovered: boolean }) => Record<string, unknown>;

async function mount(options: {
  style: (index: number) => Style;
  count?: number;
  /** A Text that follows the focused card, driven by state. */
  title?: "state" | "state-with-label";
}) {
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
  const root = createNativeRoot(scene, { viewport: { width: 1400, height: 400 }, input, text });
  const count = options.count ?? 4;
  function Shelf() {
    const [active, select] = useState(0);
    return h(
      View,
      { style: { width: 1400, height: 400 } },
      options.title
        ? h(Text, { nativeID: "title", style: { width: 300, height: 32 } }, `Card ${active + 1}`)
        : null,
      ...Array.from({ length: count }, (_, index) =>
        h(Pressable, {
          key: index,
          nativeID: `card-${index}`,
          style: options.style(index) as never,
          tvFocusPresentation:
            options.title === "state-with-label"
              ? { label: { nativeID: "title", text: `Card ${index + 1}` } }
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
  const press = (key: "left" | "right") => {
    keys.handle(key, true, (event) => input.dispatch(event));
    keys.handle(key, false, (event) => input.dispatch(event));
  };
  root.render(h(Shelf));
  await root.whenCommitted();
  observe(0);
  await root.whenCommitted();
  return {
    observe,
    press,
    committed: () => root.whenCommitted(),
    /** Move right and let React render the move, as the device would. */
    async moveRight(to: number) {
      press("right");
      observe(to);
      await root.whenCommitted();
    },
    dispose() {
      root.unmount();
      input.dispose();
    },
  };
}

const position = (index: number) => ({
  position: "absolute",
  left: 110 * index,
  top: 100,
  width: 100,
  height: 60,
});
const widthChange: (index: number) => Style =
  (index) =>
  ({ focused }) => ({
    ...position(index),
    backgroundColor: focused ? "#ffffff" : "#222222",
    borderRadius: 0,
    height: focused ? 70 : 60,
  });
const qualifying: (index: number) => Style =
  (index) =>
  ({ focused }) => ({
    ...position(index),
    backgroundColor: focused ? "#ffffff" : "#222222",
  });

const hints = (warn: { mock: { calls: unknown[][] } }) =>
  warn.mock.calls.map(([message]) => String(message));

describe("development hints for moves drawn after React renders", () => {
  it("names the card and the style that keeps a move from being early", async () => {
    dev.__DEV__ = true;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const shelf = await mount({ style: widthChange });
    await shelf.moveRight(1);
    expect(hints(warn)).toEqual([
      'react-native-roku: focus leaving "card-0" is drawn after React renders because its focused style also changes height; early paint supports backgroundColor, uniform borderColor, opacity and scale. See docs/tv-focus-performance.md',
      'react-native-roku: focus on "card-1" is drawn after React renders because its focused style also changes height; early paint supports backgroundColor, uniform borderColor, opacity and scale. See docs/tv-focus-performance.md',
    ]);
    shelf.dispose();
  });

  it("names a transform, an opacity and a color that cannot be drawn early", async () => {
    dev.__DEV__ = true;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const shelf = await mount({
      count: 3,
      style: (index) =>
        index === 0
          ? ({ focused }) => ({
              ...position(index),
              transform: [{ translateY: focused ? -4 : 0 }],
            })
          : index === 1
            ? ({ focused }) => ({ ...position(index), ...(focused ? { opacity: 1 } : {}) })
            : ({ focused }) => ({
                ...position(index),
                backgroundColor: focused ? undefined : "#222222",
              }),
    });
    await shelf.moveRight(1);
    await shelf.moveRight(2);
    const messages = hints(warn).join("\n");
    expect(messages).toContain(
      '"card-0" is drawn after React renders because its transform is not a scale',
    );
    expect(messages).toContain(
      '"card-1" is drawn after React renders because its opacity is not a number',
    );
    expect(messages).toContain(
      '"card-2" is drawn after React renders because its backgroundColor is not a color',
    );
    shelf.dispose();
  });

  it("names a style function that reads hovered or throws", async () => {
    dev.__DEV__ = true;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const shelf = await mount({
      count: 3,
      style: (index) =>
        index === 0
          ? (state) => ({ ...position(index), opacity: state.hovered ? 1 : 0.5 })
          : index === 1
            ? ({ focused }) => {
                // Only the derivation asks for the focused look before React does.
                if (focused) throw new Error("item not loaded");
                return position(index);
              }
            : qualifying(index),
    });
    shelf.press("right");
    const messages = hints(warn).join("\n");
    expect(messages).toContain(
      'focus leaving "card-0" is drawn after React renders because its style function reads hovered',
    );
    expect(messages).toContain(
      'focus on "card-1" is drawn after React renders because its style function threw (item not loaded)',
    );
    shelf.dispose();
  });

  it("reports each reason once per card, however many moves follow", async () => {
    dev.__DEV__ = true;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const shelf = await mount({ style: widthChange });
    await shelf.moveRight(1);
    const first = hints(warn).length;
    for (let round = 0; round < 3; round++) {
      shelf.press("left");
      shelf.observe(0);
      await shelf.committed();
      await shelf.moveRight(1);
    }
    expect(first).toBe(2);
    expect(hints(warn)).toHaveLength(2);
    // A card the user has not reached yet gets its own hint.
    await shelf.moveRight(2);
    expect(hints(warn)).toHaveLength(3);
    expect(hints(warn)[2]).toContain('focus on "card-2"');
    shelf.dispose();
  });

  it("stops after a fixed number of hints", async () => {
    dev.__DEV__ = true;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const shelf = await mount({ style: widthChange, count: 14 });
    for (let index = 1; index < 14; index++) await shelf.moveRight(index);
    expect(hints(warn)).toHaveLength(12);
    shelf.dispose();
  });

  it("says nothing for a move that is presented, or has no style function", async () => {
    dev.__DEV__ = true;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const shelf = await mount({ style: qualifying });
    await shelf.moveRight(1);
    await shelf.moveRight(2);
    shelf.dispose();
    expect(warn).not.toHaveBeenCalled();
  });

  it("does not warn or ask for reasons in a production build", async () => {
    // `__DEV__` is undefined in tests of a production build.
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const shelf = await mount({ style: widthChange, title: "state" });
    await shelf.moveRight(1);
    await shelf.moveRight(2);
    shelf.dispose();
    dev.__DEV__ = false;
    const explicit = await mount({ style: widthChange, title: "state" });
    await explicit.moveRight(1);
    explicit.dispose();
    expect(warn).not.toHaveBeenCalled();
  });

  it("calls a style function no more often in development than the hints need", async () => {
    const calls = async (development: boolean) => {
      resetFocusHintsForTests();
      if (development) dev.__DEV__ = true;
      else delete dev.__DEV__;
      vi.spyOn(console, "warn").mockImplementation(() => undefined);
      let total = 0;
      const shelf = await mount({
        style: (index) => (state) => {
          total++;
          return widthChange(index)(state);
        },
      });
      try {
        const before = total;
        shelf.press("right");
        return total - before;
      } finally {
        shelf.dispose();
      }
    };
    // Production asks only the card losing focus; development asks both, once.
    expect(await calls(false)).toBe(1);
    expect(await calls(true)).toBe(2);
  });

  describe("title", () => {
    it("suggests a label when a Text changes with a move to a card without one", async () => {
      dev.__DEV__ = true;
      const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
      const shelf = await mount({ style: qualifying, title: "state" });
      await shelf.moveRight(1);
      expect(hints(warn)).toHaveLength(1);
      expect(hints(warn)[0]).toContain('a Text changed after focus moved to "card-1"');
      expect(hints(warn)[0]).toContain("tvFocusPresentation={{ label: { nativeID, text } }}");
      expect(hints(warn)[0]).toContain("docs/tv-focus-performance.md#move-a-title-with-focus");
      // The same Text is reported once.
      await shelf.moveRight(2);
      expect(hints(warn)).toHaveLength(1);
      shelf.dispose();
    });

    it("says nothing when the card passes the label", async () => {
      dev.__DEV__ = true;
      const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
      const shelf = await mount({ style: qualifying, title: "state-with-label" });
      await shelf.moveRight(1);
      await shelf.moveRight(2);
      shelf.dispose();
      expect(warn).not.toHaveBeenCalled();
    });

    it("says nothing when no Text changes", async () => {
      dev.__DEV__ = true;
      const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
      const shelf = await mount({ style: qualifying });
      await shelf.moveRight(1);
      shelf.dispose();
      expect(warn).not.toHaveBeenCalled();
    });
  });
});
