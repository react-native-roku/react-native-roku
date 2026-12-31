import { createElement as h, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { RokuKeySession } from "../services/RokuKeySession";
import { recordedFontField } from "../testing/recordedFont.fixture";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import { Pressable, Text, View } from "./primitives";
import type { TVFocusPresentation } from "./nativeHostContext";

const normal = "0x1C2A38FF";
const highlight = "0x87CEFAFF";

type Style = Record<string, unknown>;
interface ShelfOptions {
  staticCards?: boolean;
  intrinsic?: boolean;
  keepTitle?: boolean;
  optIn?: boolean;
  /** Extra style of the box that holds the title. */
  box?: Style;
  /** Extra style of the title. */
  titleStyle?: Style;
  /** Put a block in the box's flow before the title. */
  sibling?: boolean;
  /** Line limit the title has while this card is selected. */
  lines?: (selected: number) => number | undefined;
  /** Replaces the presentation each card gets when `optIn` is set. */
  presentation?: (index: number, title: string) => unknown;
  /** Passes the presentation under the deprecated name. */
  deprecatedName?: boolean;
  /** Reading `hovered` keeps a style function out of automatic colors. */
  readHovered?: boolean;
  /** Give the title a nested Text child, which makes it inline text. */
  nested?: boolean;
  /** Width of one character. */
  charWidth?: number;
  /** Titles longer than 28 characters wrap in the 200 wide title. */
  title?: (index: number) => string;
}

async function mountShelf({
  staticCards = false,
  intrinsic = false,
  keepTitle = false,
  optIn = true,
  box,
  titleStyle,
  sibling = false,
  nested = false,
  presentation,
  deprecatedName = false,
  readHovered = false,
  lines,
  charWidth = 7,
  title,
}: ShelfOptions = {}) {
  const scene = new RecordingSceneGraph() as RecordingSceneGraph & {
    sampleFocus?: import("../scene/sceneGraph.types").SceneGraphPort["sampleFocus"];
  };
  const input = new NativeInput();
  const font = scene.create("font");
  let fontReady = true;
  const text = {
    prepare() {},
    font: () => font,
    // A provider reports no field font after invalidating it (for example on resume).
    preparedFieldFont: () => (fontReady ? font : undefined),
    readRetainedFontLineHeight: () => 20,
    // Only tracked text, shadows and nested text use these.
    fontAsset: () => "pkg:/fonts/test.ttf",
    fontFamily: () => "Test",
    metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * charWidth }),
  };
  const textRaster = {
    acquire: async () => ({
      image: { uri: "pkg:/raster.png", width: 200, height: 40, inset: 0 },
      release() {},
    }),
    dispose() {},
  };
  const root = createNativeRoot(scene, {
    viewport: { width: 600, height: 300 },
    input,
    text,
    textRaster,
    packagedFontMetrics: {
      Test: {
        units: 14,
        ascent: 16,
        descent: -4,
        gap: 0,
        missing: charWidth,
        ascii: String.fromCharCode(charWidth).repeat(128),
        ranges: [],
      },
    },
  });
  const focused: number[] = [];
  const pressed: number[] = [];
  const titleFor =
    title ??
    ((index: number) =>
      `Card ${index + 1}${intrinsic && index ? " with longer text".repeat(8) : ""}`);
  function Shelf() {
    const [selected, select] = useState(0);
    return h(
      View,
      { style: { width: 600, height: 300, ...box } },
      sibling ? h(View, { style: { width: 10, height: 10 } }) : null,
      h(
        Text,
        {
          nativeID: "title",
          numberOfLines: lines?.(selected),
          style: { width: 200, ...(intrinsic ? {} : { height: 32 }), ...titleStyle },
        },
        titleFor(selected),
        nested ? h(Text, null, " (nested)") : null,
      ),
      ...[0, 1, 2, 3].map((index) =>
        h(Pressable, {
          key: index,
          nativeID: `card-${index}`,
          style: staticCards
            ? { position: "absolute", width: 120, height: 70, left: 140 * index, top: 150 }
            : (state: { focused: boolean; hovered: boolean }) => {
                // Reading `hovered` keeps a style function out of automatic colors.
                if (readHovered) void state.hovered;
                return {
                  position: "absolute",
                  width: 120,
                  height: 70,
                  left: 140 * index,
                  top: 150,
                  backgroundColor: state.focused ? highlight : normal,
                };
              },
          [deprecatedName ? "unstable_tvFocusPresentation" : "tvFocusPresentation"]: optIn
            ? (presentation?.(index, titleFor(index)) ?? {
                restingColor: normal,
                focusedColor: highlight,
                label: { nativeID: "title", text: titleFor(index) },
              })
            : undefined,
          onFocus: () => {
            focused.push(index);
            if (!keepTitle) select(index);
          },
          onPress: () => pressed.push(index),
        }),
      ),
    );
  }
  const node = (id: string) => [...scene.nodes.values()].find((native) => native.fields.id === id)!;
  const observe = (index: number) =>
    scene.emit(node(`card-${index}`), "focusedChild", `card-${index}`);
  const keys = new RokuKeySession();
  const send = (key: "right" | "left" | "OK" | "back", down: boolean) =>
    keys.handle(key, down, (event) => input.dispatch(event));
  const press = (key: "right" | "left" | "select") => {
    const nativeKey = key === "select" ? "OK" : key;
    expect(send(nativeKey, true)).toBe(true);
    send(nativeKey, false);
  };
  root.render(h(Shelf));
  await root.whenCommitted();
  observe(0);
  await root.whenCommitted();
  focused.length = 0;
  scene.operations.length = 0;
  return {
    scene,
    input,
    focused,
    pressed,
    press,
    send,
    requests: () =>
      scene.operations
        .filter(({ field, value }) => field === "gainFocus" && value === true)
        .map(({ node }) => scene.nodes.get(node)?.fields.id),
    node,
    observe,
    titleFor,
    dispose() {
      root.unmount();
      input.dispose();
    },
    committed: root.whenCommitted,
    refresh: root.refreshNative,
    render: root.render,
    invalidateFont() {
      fontReady = false;
    },
  };
}

it("uses an ordinary focus request while the title font must be prepared again", async () => {
  const shelf = await mountShelf();
  try {
    shelf.invalidateFont();
    shelf.press("right");
    expect(shelf.scene.operations.map((op) => op.field)).toEqual(["gainFocus"]);
    expect(shelf.requests()).toEqual(["card-1"]);
  } finally {
    shelf.dispose();
  }
});

it("presents stable native fields in the focus batch and avoids duplicate writes after observation", async () => {
  const shelf = await mountShelf();
  try {
    const { scene, input, node } = shelf;
    const before = scene.hostCommits;
    shelf.press("right");
    expect(scene.hostCommits - before).toBe(1);
    expect(scene.operations.map(({ node, field, value }) => [node, field, value])).toEqual([
      [node("card-0").children[0].id, "color", normal],
      [node("card-1").children[0].id, "color", highlight],
      [node("title").id, "text", "Card 2"],
      [node("card-1").id, "gainFocus", true],
    ]);
    expect(input.focusedID).toBe("card-0");
    expect(shelf.focused).toEqual([]);
    scene.operations.length = 0;
    shelf.observe(1);
    await shelf.committed();
    expect(shelf.focused).toEqual([1]);
    expect(scene.operations).toEqual([]);
    expect(scene.hostCommits - before).toBe(1);
  } finally {
    shelf.dispose();
  }
});

it("presents a wrapping title's text and new height in the focus batch", async () => {
  const shelf = await mountShelf({ intrinsic: true });
  try {
    const { scene, node } = shelf;
    const title = node("title");
    expect(title.fields).toMatchObject({ numLines: 1, height: 20, text: "Card 1" });
    const before = scene.hostCommits;
    shelf.press("right");
    expect(scene.hostCommits - before).toBe(1);
    const longTitle = shelf.titleFor(1);
    const lines = Number(title.fields.numLines);
    expect(lines).toBeGreaterThan(1);
    expect(scene.operations.map(({ node, field, value }) => [node, field, value])).toEqual([
      [node("card-0").children[0].id, "color", normal],
      [node("card-1").children[0].id, "color", highlight],
      [title.id, "text", title.fields.text],
      [title.id, "numLines", lines],
      [title.id, "height", lines * 20],
      [node("card-1").id, "gainFocus", true],
    ]);
    expect(String(title.fields.text).replaceAll("\n", " ")).toBe(longTitle);
    const presented = { ...title.fields };
    scene.operations.length = 0;
    shelf.observe(1);
    await shelf.committed();
    // React's commit agrees with the early write, so it writes nothing more.
    expect(title.fields).toEqual(presented);
    expect(scene.operations).toEqual([]);
    expect(scene.hostCommits - before).toBe(1);
  } finally {
    shelf.dispose();
  }
});

it("keeps the presented highlight and title through an unrelated commit before the device reports focus", async () => {
  const shelf = await mountShelf();
  try {
    const { scene, node } = shelf;
    shelf.press("right");
    const presented = { ...node("title").fields };
    const colors = (id: string) => node(id).children[0].fields.color;
    expect(colors("card-1")).toBe(highlight);
    scene.operations.length = 0;
    // Something unrelated commits natively (a clock, a response, a native prop)
    // while the device has not yet reported the move.
    shelf.refresh();
    expect(scene.operations.filter(({ field }) => field === "color" || field === "text")).toEqual(
      [],
    );
    expect(colors("card-1")).toBe(highlight);
    expect(colors("card-0")).toBe(normal);
    expect(node("title").fields.text).toBe(presented.text);
    // The observation's own commit then agrees and writes nothing more.
    shelf.observe(1);
    await shelf.committed();
    expect(scene.operations.filter(({ field }) => field === "color" || field === "text")).toEqual(
      [],
    );
    expect(colors("card-1")).toBe(highlight);
    expect(node("title").fields.text).toBe(shelf.titleFor(1));
    // And nothing waits any longer: a later commit changes nothing either.
    shelf.refresh();
    expect(colors("card-1")).toBe(highlight);
  } finally {
    shelf.dispose();
  }
});

it("lets the commit own the presented fields once the device reports a different focus", async () => {
  const shelf = await mountShelf();
  vi.useFakeTimers();
  try {
    const { node } = shelf;
    shelf.press("right");
    // The device never reports card 2; after the request expires the rollback
    // commit restores what React rendered.
    await vi.advanceTimersByTimeAsync(2000);
    expect(node("card-1").children[0].fields.color).toBe(normal);
    expect(node("card-0").children[0].fields.color).toBe(highlight);
    expect(node("title").fields.text).toBe(shelf.titleFor(0));
  } finally {
    shelf.dispose();
    vi.useRealTimers();
  }
});

/** Replace generated ids by their order of appearance so two roots compare. */
function normalized(scene: RecordingSceneGraph) {
  const generated = new Map<string, string>();
  return JSON.parse(
    JSON.stringify(scene.snapshot(), (key, value) =>
      typeof value === "string" && value.startsWith("_roku-")
        ? (generated.get(value) ?? generated.set(value, `generated-${generated.size}`).get(value))
        : recordedFontField(key, value),
    ),
  );
}

const unit = " with longer text";
const variableTitle = (index: number) =>
  index % 2 === 0 ? `Card ${index + 1}` : `Card ${index + 1}${unit.repeat(2 + index * 2)}`;
const wrappingVariants: Array<[string, ShelfOptions]> = [
  ["plain", {}],
  ["a box shorter than the title", { box: { height: 30 } }],
  ["an authored line height", { titleStyle: { lineHeight: 26 } }],
  ["a line limit", { lines: () => 2 }],
  ["centered text", { titleStyle: { textAlign: "center" } }],
  ["padding and a gap in the box", { box: { paddingTop: 7, paddingLeft: 3, gap: 4 } }],
  ["an offset title frame", { box: { alignItems: "center" } }],
  ["single character widths", { charWidth: 19 }],
];

it.each(wrappingVariants)(
  "leaves the same native tree as the ordinary path after random moves (%s)",
  async (_name, variant) => {
    const options = { ...variant, intrinsic: true, title: variableTitle };
    const presenting = await mountShelf({ ...options, optIn: true });
    const ordinary = await mountShelf({ ...options, optIn: false });
    let seed = 20261127;
    const random = (limit: number) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed % limit;
    };
    let presented = 0;
    try {
      let index = 0;
      expect(normalized(presenting.scene)).toEqual(normalized(ordinary.scene));
      for (let round = 0; round < 60; round++) {
        const destinations: number[] = [];
        const rapid = 1 + (random(4) === 0 ? random(3) : 0);
        for (let step = 0; step < rapid; step++) {
          const key = index === 0 ? "right" : index === 3 ? "left" : random(2) ? "right" : "left";
          index += key === "right" ? 1 : -1;
          destinations.push(index);
          const titleOperations = presenting.scene.operations.length;
          presenting.press(key);
          ordinary.press(key);
          if (
            presenting.scene.operations
              .slice(titleOperations)
              .some(({ field, node }) => field === "height" && node === presenting.node("title").id)
          )
            presented++;
        }
        for (const destination of destinations) {
          presenting.observe(destination);
          ordinary.observe(destination);
          await presenting.committed();
          await ordinary.committed();
        }
        expect(normalized(presenting.scene), `round ${round}`).toEqual(normalized(ordinary.scene));
        expect(presenting.focused).toEqual(ordinary.focused);
      }
      // The workload really presented, including moves between short and long titles.
      expect(presented).toBeGreaterThan(20);
    } finally {
      presenting.dispose();
      ordinary.dispose();
    }
  },
);

it("restores a wrapping title's text and height when no observation arrives", async () => {
  const shelf = await mountShelf({ intrinsic: true });
  vi.useFakeTimers();
  try {
    const title = shelf.node("title");
    const original = { ...title.fields };
    shelf.press("right");
    expect(Number(title.fields.height)).toBeGreaterThan(20);
    await vi.advanceTimersByTimeAsync(300);
    await shelf.committed();
    expect(title.fields).toEqual(original);
    expect(shelf.node("card-0").children[0].fields.color).toBe(highlight);
    expect(shelf.node("card-1").children[0].fields.color).toBe(normal);
    expect(shelf.focused).toEqual([]);
  } finally {
    shelf.dispose();
    vi.useRealTimers();
  }
});

it("repairs a wrapping title when a port throws after enqueueing its height", async () => {
  const shelf = await mountShelf({ intrinsic: true });
  const title = shelf.node("title");
  const original = { ...title.fields };
  const write = shelf.scene.set.bind(shelf.scene);
  vi.useFakeTimers();
  const set = vi.spyOn(shelf.scene, "set").mockImplementation((ref, name, value) => {
    write(ref, name, value);
    if (ref === title && name === "height") throw Error("write outcome uncertain");
  });
  try {
    expect(() => shelf.press("right")).toThrow("write outcome uncertain");
    expect(Number(title.fields.height)).toBeGreaterThan(20);
    set.mockRestore();
    await vi.advanceTimersByTimeAsync(300);
    await shelf.committed();
    expect(title.fields).toEqual(original);
    expect(shelf.focused).toEqual([]);
  } finally {
    set.mockRestore();
    shelf.dispose();
    vi.useRealTimers();
  }
});

const noPresentation: Array<
  [string, ShelfOptions, (shelf: Awaited<ReturnType<typeof mountShelf>>) => void]
> = [
  ["fonts that must be prepared again", {}, (shelf) => shelf.invalidateFont()],
  ["a box without a fixed height", { box: { height: undefined } }, () => {}],
  ["a box without a fixed width", { box: { width: undefined } }, () => {}],
  ["another block in the box's flow", { sibling: true }, () => {}],
  ["a box that centers its content", { box: { justifyContent: "center" } }, () => {}],
  ["a box that lays out a row", { box: { flexDirection: "row" } }, () => {}],
  ["a box that wraps", { box: { flexWrap: "wrap" } }, () => {}],
  ["baseline alignment in the box", { box: { alignItems: "baseline" } }, () => {}],
  ["a title with a margin", { titleStyle: { marginTop: 3 } }, () => {}],
  ["a title with a maximum height", { titleStyle: { maxHeight: 25 } }, () => {}],
  ["a title that stretches", { titleStyle: { alignSelf: "stretch" } }, () => {}],
  ["a title that grows", { titleStyle: { flexGrow: 1 } }, () => {}],
  ["a title with padding", { titleStyle: { padding: 2 } }, () => {}],
  ["a title with a transform", { titleStyle: { transform: [{ scale: 2 }] } }, () => {}],
  ["a title with no fixed width", { titleStyle: { width: undefined } }, () => {}],
  [
    "shadow text",
    {
      titleStyle: {
        textShadowColor: "rgba(0,0,0,0.7)",
        textShadowRadius: 7,
        textShadowOffset: { width: 1, height: 2 },
      },
    },
    () => {},
  ],
  ["nested text", { nested: true }, () => {}],
];

it.each(noPresentation)(
  "writes only the focus request for a wrapping title with %s",
  async (_name, options, prepare) => {
    const shelf = await mountShelf({ intrinsic: true, ...options });
    try {
      prepare(shelf);
      shelf.press("right");
      expect(shelf.scene.operations.map((op) => op.field)).toEqual(["gainFocus"]);
      shelf.observe(1);
      await shelf.committed();
      expect(shelf.focused).toEqual([1]);
    } finally {
      shelf.dispose();
    }
  },
);

it("ends with ordinary fields when a line limit changes with the selection", async () => {
  // The renderer cannot know what the next render's line limit will be. It
  // writes with the limit the label has now, and React's commit replaces it.
  const options = {
    intrinsic: true,
    title: variableTitle,
    lines: (selected: number) => (selected % 2 ? 1 : 3),
  };
  const presenting = await mountShelf({ ...options, optIn: true });
  const ordinary = await mountShelf({ ...options, optIn: false });
  try {
    for (const [key, destination] of [
      ["right", 1],
      ["right", 2],
      ["right", 3],
      ["left", 2],
    ] as const) {
      presenting.press(key);
      ordinary.press(key);
      presenting.observe(destination);
      ordinary.observe(destination);
      await presenting.committed();
      await ordinary.committed();
      expect(normalized(presenting.scene)).toEqual(normalized(ordinary.scene));
    }
  } finally {
    presenting.dispose();
    ordinary.dispose();
  }
});

it("reconciles a projected label even when React leaves its text unchanged", async () => {
  const shelf = await mountShelf({ keepTitle: true });
  try {
    shelf.press("right");
    expect(shelf.node("title").fields.text).toBe("Card 2");
    shelf.observe(1);
    await shelf.committed();
    expect(shelf.node("title").fields.text).toBe("Card 1");
  } finally {
    shelf.dispose();
  }
});

it("restores a presentation when no native focus observation arrives", async () => {
  const shelf = await mountShelf();
  vi.useFakeTimers();
  try {
    shelf.press("right");
    expect(shelf.node("title").fields.text).toBe("Card 2");
    await vi.advanceTimersByTimeAsync(300);
    await shelf.committed();
    expect(shelf.node("title").fields.text).toBe("Card 1");
    expect(shelf.node("card-0").children[0].fields.color).toBe(highlight);
    expect(shelf.node("card-1").children[0].fields.color).toBe(normal);
    expect(shelf.focused).toEqual([]);
  } finally {
    shelf.dispose();
    vi.useRealTimers();
  }
});

it.each([false, true])(
  "retries the same native ID after a missed observation (opt-in %s)",
  async (optIn) => {
    const shelf = await mountShelf({ optIn });
    vi.useFakeTimers();
    try {
      shelf.press("right");
      shelf.press("select");
      expect(shelf.requests()).toEqual(["card-1"]);
      await vi.advanceTimersByTimeAsync(300);
      await shelf.committed();
      expect(shelf.node("title").fields.text).toBe("Card 1");
      expect(shelf.pressed).toEqual([]);

      shelf.press("right");
      expect(shelf.requests()).toEqual(["card-1", "card-1"]);
      // The acknowledgement could belong to either of the same-ID requests.
      // An OK down delivered before this observation cannot activate on release.
      shelf.send("OK", true);
      shelf.observe(1);
      shelf.observe(1);
      shelf.send("OK", false);
      expect(shelf.focused).toEqual([1]);
      expect(shelf.pressed).toEqual([]);

      shelf.press("select");
      shelf.send("OK", false);
      expect(shelf.pressed).toEqual([1]);
      shelf.press("left");
      shelf.observe(0);
      expect(shelf.requests()).toEqual(["card-1", "card-1", "card-0"]);
      expect(shelf.focused).toEqual([1, 0]);
    } finally {
      shelf.dispose();
      vi.useRealTimers();
    }
  },
);

it.each([false, true])(
  "accepts a late observation after fallback from a lost gain and observed blur (opt-in %s)",
  async (optIn) => {
    const shelf = await mountShelf({ optIn });
    vi.useFakeTimers();
    try {
      shelf.press("right");
      shelf.scene.emit(shelf.node("card-0"), "focusedChild", null);
      expect(shelf.input.focusedID).toBeNull();
      await vi.advanceTimersByTimeAsync(300);
      shelf.press("right");
      expect(shelf.requests()).toEqual(["card-1", "card-1"]);
      await vi.advanceTimersByTimeAsync(300);
      shelf.send("OK", true);
      shelf.observe(1);
      shelf.observe(1);
      shelf.send("OK", false);
      expect(shelf.pressed).toEqual([]);
      shelf.press("select");
      expect(shelf.pressed).toEqual([1]);
    } finally {
      shelf.dispose();
      vi.useRealTimers();
    }
  },
);

it.each([false, true])(
  "keeps reversal and Select ordered after recovery (opt-in %s)",
  async (optIn) => {
    const shelf = await mountShelf({ optIn });
    vi.useFakeTimers();
    try {
      shelf.press("right");
      shelf.press("select");
      await vi.advanceTimersByTimeAsync(300);
      shelf.observe(1);
      await vi.advanceTimersByTimeAsync(0);
      shelf.press("right");
      shelf.press("left");
      shelf.press("select");
      shelf.observe(1); // Duplicate source observation while waiting for card 2.
      await vi.advanceTimersByTimeAsync(0);
      expect(shelf.pressed).toEqual([]);
      shelf.observe(2);
      await vi.advanceTimersByTimeAsync(0);
      shelf.observe(2);
      await vi.advanceTimersByTimeAsync(0);
      expect(shelf.requests()).toEqual(["card-1", "card-2", "card-1"]);
      expect(shelf.pressed).toEqual([]);
      shelf.observe(1);
      await vi.advanceTimersByTimeAsync(0);
      shelf.observe(1);
      await vi.advanceTimersByTimeAsync(0);
      expect(shelf.focused).toEqual([1, 2, 1]);
      expect(shelf.pressed).toEqual([1]);
    } finally {
      shelf.dispose();
      vi.useRealTimers();
    }
  },
);

it("keeps Select fenced when an earlier destination is observed during a different retry", async () => {
  const shelf = await mountShelf({ optIn: false });
  vi.useFakeTimers();
  try {
    shelf.observe(1);
    shelf.press("right");
    await vi.advanceTimersByTimeAsync(300);
    shelf.press("left");
    expect(shelf.requests()).toEqual(["card-2", "card-0"]);
    shelf.observe(2);
    shelf.send("OK", true);
    shelf.observe(0);
    shelf.send("OK", false);
    expect(shelf.pressed).toEqual([]);
    shelf.press("select");
    expect(shelf.pressed).toEqual([0]);
  } finally {
    shelf.dispose();
    vi.useRealTimers();
  }
});

it("uses native readback after a lost event and rejects a reply superseded by a new request", async () => {
  const shelf = await mountShelf({ optIn: false });
  vi.useFakeTimers();
  const replies: (() => void)[] = [];
  shelf.scene.sampleFocus = (candidates, reply) => {
    expect(candidates.map(({ id }) => shelf.scene.nodes.get(id)?.fields.id)).toEqual([
      "card-1",
      "card-0",
    ]);
    replies.push(() => reply(candidates[0]));
  };
  try {
    shelf.press("right");
    shelf.press("select");
    await vi.advanceTimersByTimeAsync(300);
    shelf.press("right");
    await vi.advanceTimersByTimeAsync(300);
    replies[0]();
    expect(shelf.input.focusedID).toBe("card-0");
    replies[1]();
    expect(shelf.input.focusedID).toBe("card-1");
    expect(shelf.pressed).toEqual([]);
    shelf.press("select");
    expect(shelf.pressed).toEqual([1]);
  } finally {
    shelf.dispose();
    vi.useRealTimers();
  }
});

it("preserves the latest title and highlight through queued reversal and Select", async () => {
  const shelf = await mountShelf();
  try {
    for (const key of ["right", "right", "right", "left", "select"] as const) shelf.press(key);
    expect(shelf.pressed).toEqual([]);
    for (const [observed, requested] of [
      [1, 2],
      [2, 3],
      [3, 2],
      [2, 2],
    ]) {
      shelf.observe(observed);
      await shelf.committed();
      expect(shelf.node("title").fields.text).toBe(shelf.titleFor(requested));
      expect(
        [0, 1, 2, 3].filter(
          (index) => shelf.node(`card-${index}`).children[0].fields.color === highlight,
        ),
      ).toEqual([requested]);
    }
    expect(shelf.focused).toEqual([1, 2, 3, 2]);
    expect(shelf.pressed).toEqual([2]);
  } finally {
    shelf.dispose();
  }
});

it("repairs native fields when a port throws after enqueueing a presentation write", async () => {
  const shelf = await mountShelf();
  const title = shelf.node("title");
  const write = shelf.scene.set.bind(shelf.scene);
  vi.useFakeTimers();
  const set = vi.spyOn(shelf.scene, "set").mockImplementation((ref, name, value) => {
    write(ref, name, value);
    if (ref === title && name === "text" && value === "Card 2")
      throw Error("write outcome uncertain");
  });
  try {
    expect(() => shelf.press("right")).toThrow("write outcome uncertain");
    expect(title.fields.text).toBe("Card 2");
    set.mockRestore();
    await vi.advanceTimersByTimeAsync(300);
    await shelf.committed();
    expect(title.fields.text).toBe("Card 1");
    expect(shelf.node("card-0").children[0].fields.color).toBe(highlight);
    expect(shelf.node("card-1").children[0].fields.color).toBe(normal);
    expect(shelf.focused).toEqual([]);
  } finally {
    set.mockRestore();
    shelf.dispose();
    vi.useRealTimers();
  }
});

it.each([false, true])(
  "retires a pending focus request when Back replaces its route (opt-in %s)",
  async (optIn) => {
    const shelf = await mountShelf({ optIn });
    vi.useFakeTimers();
    const removeBack = shelf.input.addBackHandler(() => {
      shelf.render(h(Pressable, { nativeID: "restored", style: { width: 120, height: 68 } }));
      return true;
    });
    try {
      const oldTitle = shelf.node("title");
      shelf.press("right");
      expect(oldTitle.fields.text).toBe(optIn ? "Card 2" : "Card 1");
      shelf.press("select");
      expect(shelf.input.dispatch({ key: "back", phase: "down" })).toBe(true);
      await shelf.committed();
      expect(shelf.scene.nodes.has(oldTitle.id)).toBe(false);
      const restored = shelf.node("restored");
      shelf.scene.emit(restored, "focusedChild", "restored");
      expect(shelf.input.focusedID).toBe("restored");
      const beforeDeadline = shelf.scene.snapshot();
      await vi.advanceTimersByTimeAsync(300);
      expect(shelf.scene.snapshot()).toEqual(beforeDeadline);
      expect(shelf.focused).toEqual([]);
      expect(shelf.pressed).toEqual([]);
    } finally {
      removeBack();
      shelf.dispose();
      vi.useRealTimers();
    }
  },
);

it.each([false, true])(
  "expires neither input nor native work after unmount (opt-in %s)",
  async (optIn) => {
    const shelf = await mountShelf({ optIn });
    vi.useFakeTimers();
    const destination = shelf.node("card-1");
    const probe = vi.fn();
    shelf.scene.sampleFocus = probe;
    try {
      shelf.press("right");
      shelf.send("OK", true);
      shelf.dispose();
      const retired = shelf.scene.snapshot();
      await vi.advanceTimersByTimeAsync(300);
      expect(shelf.scene.nodes.has(destination.id)).toBe(false);
      expect(probe).not.toHaveBeenCalled();
      expect(shelf.scene.snapshot()).toEqual(retired);
      expect(shelf.focused).toEqual([]);
      expect(shelf.pressed).toEqual([]);
    } finally {
      shelf.dispose();
      vi.useRealTimers();
    }
  },
);

const fieldsOf = (shelf: Awaited<ReturnType<typeof mountShelf>>) =>
  shelf.scene.operations.map((op) => op.field);
const presentedFields = ["color", "color", "text", "gainFocus"];

describe("the tvFocusPresentation prop", () => {
  it("reads the colors from the style function when only a label is given", async () => {
    const shelf = await mountShelf({
      presentation: (_index, text) => ({ label: { nativeID: "title", text } }),
    });
    try {
      shelf.press("right");
      expect(fieldsOf(shelf)).toEqual(presentedFields);
      expect(shelf.node("title").fields.text).toBe("Card 2");
      expect(shelf.node("card-1").children[0].fields.color).toBe(highlight);
      expect(shelf.node("card-0").children[0].fields.color).toBe(normal);
      shelf.observe(1);
      await shelf.committed();
      expect(shelf.node("title").fields.text).toBe("Card 2");
    } finally {
      shelf.dispose();
    }
  });

  it("presents the same fields with explicit colors and with derived ones", async () => {
    const results: unknown[] = [];
    for (const presentation of [
      undefined,
      (_index: number, text: string) => ({ label: { nativeID: "title", text } }),
    ]) {
      const shelf = await mountShelf({ presentation, intrinsic: true });
      try {
        shelf.press("right");
        shelf.observe(1);
        await shelf.committed();
        results.push([fieldsOf(shelf).slice(0, 6), { ...shelf.node("title").fields }]);
      } finally {
        shelf.dispose();
      }
    }
    expect(results[1]).toEqual(results[0]);
  });

  it("presents colors alone without a label", async () => {
    const shelf = await mountShelf({
      presentation: () => ({ focusedColor: highlight, restingColor: normal }),
    });
    try {
      shelf.press("right");
      expect(fieldsOf(shelf)).toEqual(["color", "color", "gainFocus"]);
    } finally {
      shelf.dispose();
    }
  });

  it("uses explicit colors even when the style function would give others", async () => {
    // The card is painted with `highlight` when focused. Explicit colors that do
    // not match its real background decline the presentation instead of lying.
    const shelf = await mountShelf({
      presentation: (_index, text) => ({
        focusedColor: "0xFF0000FF",
        restingColor: normal,
        label: { nativeID: "title", text },
      }),
    });
    try {
      shelf.press("right");
      expect(fieldsOf(shelf)).toEqual(["gainFocus"]);
    } finally {
      shelf.dispose();
    }
  });

  it("ignores one color given alone and reads both from the style function", async () => {
    const shelf = await mountShelf({
      presentation: (_index, text) => ({
        focusedColor: "0xFF0000FF",
        label: { nativeID: "title", text },
      }),
    });
    try {
      shelf.press("right");
      expect(fieldsOf(shelf)).toEqual(presentedFields);
    } finally {
      shelf.dispose();
    }
  });

  it("falls back to the focus request alone when the colors cannot be read", async () => {
    const shelf = await mountShelf({
      readHovered: true,
      presentation: (_index, text) => ({ label: { nativeID: "title", text } }),
    });
    try {
      shelf.press("right");
      expect(fieldsOf(shelf)).toEqual(["gainFocus"]);
      shelf.observe(1);
      await shelf.committed();
      expect(shelf.node("title").fields.text).toBe("Card 2");
    } finally {
      shelf.dispose();
    }
  });

  it("accepts a single color only as a type error", () => {
    const valid: TVFocusPresentation[] = [
      {},
      { label: { nativeID: "a", text: "b" } },
      { focusedColor: "red", restingColor: "blue" },
      { focusedColor: 1, restingColor: 2, label: { nativeID: "a", text: "b" } },
    ];
    // @ts-expect-error A focused color needs a resting color.
    const invalid: TVFocusPresentation = { focusedColor: "red" };
    expect(valid.length + Object.keys(invalid).length).toBe(5);
  });
});

describe("the deprecated unstable_tvFocusPresentation name", () => {
  it("presents the same fields as the stable name", async () => {
    const results: unknown[] = [];
    for (const deprecatedName of [false, true]) {
      const shelf = await mountShelf({ deprecatedName, intrinsic: true });
      try {
        shelf.press("right");
        shelf.observe(1);
        await shelf.committed();
        results.push([fieldsOf(shelf).slice(0, 6), { ...shelf.node("title").fields }]);
      } finally {
        shelf.dispose();
      }
    }
    expect(results[1]).toEqual(results[0]);
    expect((results[0] as string[][])[0]).toContain("height");
  });
});

it("presents a declared title on static cards without requiring a focus color", async () => {
  const shelf = await mountShelf({
    staticCards: true,
    presentation: (_index, text) => ({ label: { nativeID: "title", text } }),
  });
  try {
    shelf.press("right");
    expect(shelf.node("title").fields.text).toBe("Card 2");
    shelf.observe(1);
    await shelf.committed();
    expect(shelf.node("title").fields.text).toBe("Card 2");
  } finally {
    shelf.dispose();
  }
});
