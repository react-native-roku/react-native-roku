import { createElement as h, createRef, useState, type RefObject } from "react";
import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RecordingSceneGraph, type RecordedSceneNode } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { FlatList, type FlatListHandle } from "./flatList";
import { NativeInput } from "./NativeInput";
import { Pressable, Text, View } from "./primitives";
import { ScrollView, type ScrollEvent, type ScrollViewHandle } from "./scrollView";

// The old path is the new one with early writes refused: a test can run the
// same journey both ways and compare what the device would be left with.
const early = vi.hoisted(() => ({ enabled: true, refused: 0, written: 0 }));
vi.mock("./root/scrollPresentation", async (original) => {
  const module = await original<typeof import("./root/scrollPresentation")>();
  return {
    ...module,
    presentScrollLayers(...args: Parameters<typeof module.presentScrollLayers>) {
      if (!early.enabled) return false;
      const result = module.presentScrollLayers(...args);
      if (result) early.written++;
      else early.refused++;
      return result;
    },
  };
});

/** Holds font preparation, so a commit stays unfinished until released. */
interface FontGate {
  ready: boolean;
  waiting: Array<() => void>;
}

/** A text provider that keeps prepared field fonts, as a device provider does,
 * so the committed layout can be reused. */
function textProvider(scene: RecordingSceneGraph, gate?: FontGate) {
  const font = scene.create("font");
  return {
    prepare: (): Promise<void> | void =>
      gate && !gate.ready ? new Promise<void>((resolve) => gate.waiting.push(resolve)) : undefined,
    font: () => font,
    preparedFieldFont: () => font,
    readRetainedFontLineHeight: () => 20,
    fontAsset: () => "pkg:/fonts/test.ttf",
    metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 7 }),
  };
}

afterEach(() => {
  early.enabled = true;
  early.refused = early.written = 0;
  vi.restoreAllMocks();
});

const settle = async (root: ReturnType<typeof createNativeRoot>) => {
  for (let index = 0; index < 4; index++) {
    await root.whenCommitted();
    root.flush();
  }
};

/** Replace generated ids by their order of appearance so two roots compare. */
function normalized(scene: RecordingSceneGraph) {
  const generated = new Map<string, string>();
  const snapshot = (node: RecordedSceneNode): unknown => ({
    type: node.type,
    fields: Object.fromEntries(
      Object.entries(node.fields).map(([name, value]) => [
        name,
        value && typeof value === "object" && "children" in value
          ? `node:${(value as unknown as RecordedSceneNode).type}`
          : value,
      ]),
    ),
    children: node.children.map(snapshot),
  });
  return JSON.parse(
    JSON.stringify(snapshot(scene.root), (_key, value) =>
      typeof value === "string" && value.startsWith("_roku-")
        ? (generated.get(value) ?? generated.set(value, `generated-${generated.size}`).get(value))
        : value,
    ),
  );
}

interface Options {
  /** Content extent along the scrolled axis at the start. */
  size?: number;
  indicators?: boolean;
  horizontal?: boolean;
  gate?: FontGate;
  style?: Record<string, unknown>;
  frame?: Record<string, unknown>;
}

async function mountScroll(options: Options = {}) {
  const scene = new RecordingSceneGraph();
  const input = new NativeInput();
  const root = createNativeRoot(scene, {
    viewport: { width: 400, height: 300 },
    input,
    text: textProvider(scene, options.gate),
    onError(error) {
      throw error;
    },
  });
  const scroll = createRef<ScrollViewHandle>();
  const events: ScrollEvent["nativeEvent"][] = [];
  const control: { resize: (size: number) => void; label: (value: string) => void } = {
    resize: () => undefined,
    label: () => undefined,
  };
  function Fixture() {
    const [size, setSize] = useState(options.size ?? 400);
    const [selected, select] = useState(0);
    control.resize = setSize;
    control.label = (value) => select(value.length % 5);
    const extent = options.horizontal ? { width: size, height: 100 } : { width: 200, height: size };
    return h(
      View,
      { style: { width: 400, height: 300, ...options.frame } },
      h(
        ScrollView,
        {
          ref: scroll,
          nativeID: "window",
          horizontal: options.horizontal,
          style: { width: 200, height: 100, flexGrow: 0, paddingTop: 2, ...options.style },
          showsVerticalScrollIndicator: options.indicators,
          showsHorizontalScrollIndicator: options.indicators,
          onScroll: (event: ScrollEvent) =>
            events.push(JSON.parse(JSON.stringify(event.nativeEvent))),
        },
        h(
          View,
          { nativeID: "content", style: extent },
          ...[0, 1, 2, 3].map((index) =>
            h(Pressable, {
              key: index,
              nativeID: `card-${index}`,
              style: { position: "absolute", left: 10 * index, top: 5, width: 8, height: 8 },
              onFocus: () => {
                const target = index * 37 + selected;
                if (options.horizontal) scroll.current!.scrollTo({ x: target });
                else scroll.current!.scrollTo({ y: target });
              },
            }),
          ),
        ),
      ),
      h(Text, { style: { fontSize: 14 + selected } }, options.gate ? "label " + selected : "label"),
    );
  }
  root.render(h(Fixture));
  await settle(root);
  const node = (id: string) => [...scene.nodes.values()].find((entry) => entry.fields.id === id)!;
  // The scrolled layer is the window's first child.
  const layer = () => node("window").children[0];
  return {
    scene,
    root,
    input,
    scroll: scroll.current!,
    events,
    node,
    layer,
    resize: (size: number) => root.runSync(() => control.resize(size)),
    control,
    focus: (index: number) => input.observeFocus(`card-${index}`, true),
    translations: (target: RecordedSceneNode) =>
      scene.operations.filter((op) => op.node === target.id && op.field === "translation"),
    dispose() {
      root.unmount();
      input.dispose();
    },
  };
}

/** Records, at each render of a ScrollView, how far the native log had come. */
function probeRenders(scene: RecordingSceneGraph) {
  const renders: Array<{ operations: number; batches: number; translations: unknown[] }> = [];
  const original = (ScrollView as unknown as { render: (...args: unknown[]) => unknown }).render;
  (ScrollView as unknown as { render: unknown }).render = (...args: unknown[]) => {
    renders.push({
      operations: scene.operations.length,
      batches: scene.hostCommits,
      translations: [...scene.nodes.values()].map((node) => node.fields.translation),
    });
    return original(...args);
  };
  return {
    renders,
    restore() {
      (ScrollView as unknown as { render: unknown }).render = original;
    },
  };
}

describe("scrolling writes the native offset in the scrollTo call", () => {
  it("writes the content translation in one native batch before React renders the offset", async () => {
    const f = await mountScroll();
    const probe = probeRenders(f.scene);
    try {
      expect(f.layer().fields.translation).toEqual([0, 2]);
      f.scene.operations.length = 0;
      const batches = f.scene.hostCommits;
      f.scroll.scrollTo({ y: 150, animated: false });
      expect(early.written).toBe(1);
      // The first render of the new offset came after the whole write.
      expect(probe.renders.length).toBeGreaterThan(0);
      const first = probe.renders[0];
      const writes = f.translations(f.layer());
      expect(writes).toHaveLength(1);
      expect(f.scene.operations.indexOf(writes[0])).toBeLessThan(first.operations);
      expect(first.batches - batches).toBe(1);
      expect(writes[0].value).toEqual([0, 2 - 150]);
      await settle(f.root);
      // React's commit agrees: nothing more is written for the offset.
      expect(f.translations(f.layer())).toHaveLength(1);
      expect(f.layer().fields.translation).toEqual([0, -148]);
    } finally {
      probe.restore();
      f.dispose();
    }
  });

  it("clamps to the committed content and viewport sizes", async () => {
    const f = await mountScroll();
    try {
      f.scene.operations.length = 0;
      f.scroll.scrollTo({ y: 5000 });
      expect(f.layer().fields.translation).toEqual([0, 2 - 300]);
      f.scroll.scrollToEnd();
      f.scroll.scrollTo({ x: 90, y: 10 });
      expect(f.layer().fields.translation).toEqual([0, 2 - 10]);
      await settle(f.root);
      expect(f.layer().fields.translation).toEqual([0, -8]);
    } finally {
      f.dispose();
    }
  });

  it("moves the scroll indicator with the content", async () => {
    const f = await mountScroll({ indicators: true });
    const probe = probeRenders(f.scene);
    try {
      const thumb = f.node("window").children[1];
      expect(thumb).toBeDefined();
      const rest = thumb.fields.translation as number[];
      f.scene.operations.length = 0;
      f.scroll.scrollTo({ y: 200 });
      const written = f.translations(thumb);
      expect(written).toHaveLength(1);
      expect(f.scene.operations.indexOf(written[0])).toBeLessThan(probe.renders[0].operations);
      expect((written[0].value as number[])[1]).toBeGreaterThan(rest[1]);
      const expected = { ...thumb.fields };
      await settle(f.root);
      expect(f.translations(thumb)).toHaveLength(1);
      expect(thumb.fields.translation).toEqual(expected.translation);
    } finally {
      probe.restore();
      f.dispose();
    }
  });

  it("shows the scroll indicator in the same native batch as the offset, so the render that follows writes neither", async () => {
    vi.useFakeTimers();
    const f = await mountScroll({ indicators: true });
    // The indicator the first layout flashed has hidden again.
    await vi.advanceTimersByTimeAsync(900);
    await settle(f.root);
    const probe = probeRenders(f.scene);
    try {
      const thumb = f.node("window").children[1];
      expect(thumb.fields.opacity).toBe(0);
      const fieldWrites = (field: string) =>
        f.scene.operations.filter((op) => op.node === thumb.id && op.field === field);
      f.scene.operations.length = 0;
      const batches = f.scene.hostCommits;
      f.scroll.scrollTo({ y: 200 });
      const [shown] = fieldWrites("opacity");
      expect(shown.value).toBe(1);
      expect(fieldWrites("translation")).toHaveLength(1);
      // Both writes were made before React rendered, in one native batch.
      expect(f.scene.operations.indexOf(shown)).toBeLessThan(probe.renders[0].operations);
      expect(probe.renders[0].batches - batches).toBe(1);
      await settle(f.root);
      expect(fieldWrites("opacity")).toHaveLength(1);
      expect(fieldWrites("translation")).toHaveLength(1);
      expect(thumb.fields.opacity).toBe(1);
    } finally {
      probe.restore();
      f.dispose();
      vi.useRealTimers();
    }
  });

  it("leaves a scroll made by a focus handler with one native batch before React renders", async () => {
    vi.useFakeTimers();
    const f = await mountScroll({ indicators: true });
    // The indicator the first layout flashed has hidden again.
    await vi.advanceTimersByTimeAsync(900);
    await settle(f.root);
    const probe = probeRenders(f.scene);
    try {
      const thumb = f.node("window").children[1];
      f.scene.operations.length = 0;
      probe.renders.length = 0;
      const batches = f.scene.hostCommits;
      f.input.observeFocus("card-1", true);
      // The handler ran and wrote the offset and the indicator; React has not rendered.
      expect(probe.renders).toHaveLength(0);
      expect(f.scene.hostCommits - batches).toBe(1);
      expect(f.scene.operations.map((op) => `${op.node}.${op.field}`)).toEqual(
        expect.arrayContaining([`${thumb.id}.opacity`, `${thumb.id}.translation`]),
      );
      const early = f.scene.operations.length;
      await settle(f.root);
      expect(probe.renders.length).toBeGreaterThan(0);
      // The deferred render agrees with the early writes about the scroll.
      const later = f.scene.operations.slice(early);
      expect(later.filter((op) => op.node === thumb.id)).toEqual([]);
      expect(later.filter((op) => op.node === f.layer().id && op.field === "translation")).toEqual(
        [],
      );
    } finally {
      probe.restore();
      f.dispose();
      vi.useRealTimers();
    }
  });

  it("scrolls horizontally and to the end of a horizontal view", async () => {
    const f = await mountScroll({ horizontal: true, size: 600 });
    try {
      f.scene.operations.length = 0;
      f.scroll.scrollTo({ x: 120 });
      expect(f.layer().fields.translation).toEqual([-120, 2]);
      f.scroll.scrollToEnd({ animated: false });
      expect(f.layer().fields.translation).toEqual([-400, 2]);
      await settle(f.root);
      expect(f.layer().fields.translation).toEqual([-400, 2]);
      expect(f.events.at(-1)?.contentOffset).toEqual({ x: 400, y: 0 });
    } finally {
      f.dispose();
    }
  });

  it("returns to the committed offset when scrolled away and back before React renders", async () => {
    const f = await mountScroll();
    try {
      f.scroll.scrollTo({ y: 60 });
      await settle(f.root);
      f.scene.operations.length = 0;
      f.root.runSync(() => {
        f.scroll.scrollTo({ y: 200 });
        expect(f.layer().fields.translation).toEqual([0, 2 - 200]);
        f.scroll.scrollTo({ y: 60 });
      });
      await settle(f.root);
      expect(f.layer().fields.translation).toEqual([0, 2 - 60]);
      // The last write is the committed offset again.
      expect(f.translations(f.layer()).at(-1)?.value).toEqual([0, -58]);
    } finally {
      f.dispose();
    }
  });

  it("re-clamps when the content shrinks in the same update", async () => {
    const f = await mountScroll();
    try {
      f.root.runSync(() => {
        f.scroll.scrollTo({ y: 275 });
        f.resize(180);
      });
      await settle(f.root);
      expect(f.layer().fields.translation).toEqual([0, 2 - 80]);
      expect(f.events.at(-1)?.contentOffset).toEqual({ x: 0, y: 80 });
    } finally {
      f.dispose();
    }
  });
});

describe("scrolling falls back to React's commit", () => {
  it("writes nothing early before the viewport and content have a size", async () => {
    const scene = new RecordingSceneGraph();
    const root = createNativeRoot(scene, {
      viewport: { width: 400, height: 300 },
      text: textProvider(scene),
    });
    const scroll = createRef<ScrollViewHandle>();
    try {
      root.render(
        h(
          ScrollView,
          { ref: scroll, nativeID: "window", style: { width: 200, height: 100, flexGrow: 0 } },
          h(View, { style: { width: 200, height: 400 } }),
        ),
      );
      scroll.current!.scrollTo({ y: 120 });
      expect(early.written + early.refused).toBe(0);
      await settle(root);
      const window = [...scene.nodes.values()].find((entry) => entry.fields.id === "window")!;
      expect(window.children[0].fields.translation).toEqual([0, -120]);
    } finally {
      root.unmount();
    }
  });

  it("writes nothing early while a commit is still being prepared", async () => {
    const gate: FontGate = { ready: true, waiting: [] };
    const f = await mountScroll({ gate });
    try {
      gate.ready = false;
      f.root.runSync(() => f.control.label("pending"));
      const direct = process.env.RNR_TEST_ENGINE === "direct";
      if (direct) {
        expect(gate.waiting).toHaveLength(0);
        expect([...f.scene.nodes.values()].some((node) => node.fields.text === "label 2")).toBe(
          true,
        );
      } else expect(gate.waiting.length).toBeGreaterThan(0);
      f.scene.operations.length = 0;
      f.scroll.scrollTo({ y: 90 });
      if (direct) {
        expect(early.written).toBe(1);
        expect(f.layer().fields.translation).toEqual([0, 2 - 90]);
      } else {
        expect(early.refused).toBe(1);
        expect(f.translations(f.layer())).toEqual([]);
      }
      gate.ready = true;
      for (const release of gate.waiting.splice(0)) release();
      await settle(f.root);
      expect(f.layer().fields.translation).toEqual([0, 2 - 90]);
      expect(f.events.at(-1)?.contentOffset).toEqual({ x: 0, y: 90 });
    } finally {
      gate.ready = true;
      for (const release of gate.waiting.splice(0)) release();
      f.dispose();
    }
  });

  it("writes nothing early when the committed text provider keeps no field fonts", async () => {
    const scene = new RecordingSceneGraph();
    const root = createNativeRoot(scene, {
      viewport: { width: 400, height: 300 },
      text: {
        prepare() {},
        metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 7 }),
      },
    });
    const scroll = createRef<ScrollViewHandle>();
    try {
      root.render(
        h(
          ScrollView,
          { ref: scroll, nativeID: "window", style: { width: 200, height: 100, flexGrow: 0 } },
          h(View, { style: { width: 200, height: 400 } }),
        ),
      );
      await settle(root);
      scroll.current!.scrollTo({ y: 120 });
      if (process.env.RNR_TEST_ENGINE === "direct") {
        const window = [...scene.nodes.values()].find((n) => n.fields.id === "window")!;
        expect(window.children[0].fields.translation).toEqual([0, -120]);
        expect(early.written).toBe(1);
      } else expect(early.refused).toBe(1);
      await settle(root);
      const window = [...scene.nodes.values()].find((entry) => entry.fields.id === "window")!;
      expect(window.children[0].fields.translation).toEqual([0, -120]);
    } finally {
      root.unmount();
    }
  });

  it("leaves a view whose ancestor aligns to a baseline, or that is hidden, to React", async () => {
    for (const frame of [{ alignItems: "baseline" }, { display: "none" }]) {
      const f = await mountScroll({ frame });
      try {
        f.scroll.scrollTo({ y: 50 });
        expect(early.written, JSON.stringify(frame)).toBe(0);
        await settle(f.root);
        // A hidden view reports no layout, so it has no viewport to scroll in
        // until it is shown; the offset waits for that.
        if (frame.display === "none") expect(f.events.length).toBe(0);
        else expect(f.events.length).toBeGreaterThan(0);
      } finally {
        f.dispose();
      }
    }
  });

  it("leaves a view whose content is not translated to React", async () => {
    const f = await mountScroll({ style: { flexWrap: "wrap" } });
    try {
      f.scroll.scrollTo({ y: 50 });
      expect(early.written + early.refused).toBe(0);
      await settle(f.root);
      expect(f.events.at(-1)?.contentOffset.y).toBe(50);
    } finally {
      f.dispose();
    }
  });

  it("leaves a scrolled view to React while a size change is waiting for a render", async () => {
    const f = await mountScroll({ indicators: true });
    try {
      // The content just changed size; the indicators have not rendered it yet.
      f.root.runSync(() => f.resize(900));
      f.scene.operations.length = 0;
      f.scroll.scrollTo({ y: 10 });
      await settle(f.root);
      expect(f.layer().fields.translation).toEqual([0, 2 - 10]);
    } finally {
      f.dispose();
    }
  });
});

describe("scroll events and animation", () => {
  const run = async (animated: boolean) => {
    const f = await mountScroll();
    try {
      f.events.length = 0;
      f.scroll.scrollTo({ y: 100, animated });
      const synchronous = f.events.length;
      await settle(f.root);
      return { synchronous, events: [...f.events], tree: normalized(f.scene) };
    } finally {
      f.dispose();
    }
  };

  it("delivers onScroll after React's commit with the same values as before", async () => {
    early.enabled = false;
    const before = await run(false);
    early.enabled = true;
    const after = await run(false);
    expect(after.synchronous).toBe(0);
    expect(after.events).toEqual(before.events);
    expect(after.events).toEqual([
      {
        contentOffset: { x: 0, y: 100 },
        contentSize: { width: 200, height: 400 },
        layoutMeasurement: { width: 200, height: 100 },
      },
    ]);
    expect(after.tree).toEqual(before.tree);
  });

  it("keeps animated scrolls on the animation path", async () => {
    vi.useFakeTimers();
    try {
      const run = async () => {
        const f = await mountScroll();
        try {
          f.events.length = 0;
          f.scene.operations.length = 0;
          f.scroll.scrollTo({ y: 200, animated: true });
          await vi.advanceTimersByTimeAsync(400);
          await settle(f.root);
          return {
            writes: f.translations(f.layer()).map((op) => op.value),
            events: f.events.map((event) => event.contentOffset.y),
          };
        } finally {
          f.dispose();
        }
      };
      early.enabled = false;
      const before = await run();
      early.enabled = true;
      early.written = early.refused = 0;
      const after = await run();
      expect(early.written + early.refused).toBe(0);
      expect(after).toEqual(before);
      expect(before.writes.length).toBeGreaterThan(2);
      expect(after.writes.at(-1)).toEqual([0, 2 - 200]);
    } finally {
      vi.useRealTimers();
    }
  });
});

type Step =
  | { kind: "to"; offset: number }
  | { kind: "end" }
  | { kind: "resize"; size: number }
  | { kind: "focus"; index: number }
  | { kind: "both"; offset: number; size: number }
  | { kind: "twice"; first: number; second: number };

const steps = fc.array(
  fc.oneof(
    fc.record({ kind: fc.constant("to" as const), offset: fc.integer({ min: 0, max: 700 }) }),
    fc.record({ kind: fc.constant("end" as const) }),
    fc.record({ kind: fc.constant("resize" as const), size: fc.integer({ min: 40, max: 700 }) }),
    fc.record({ kind: fc.constant("focus" as const), index: fc.integer({ min: 0, max: 3 }) }),
    fc.record({
      kind: fc.constant("both" as const),
      offset: fc.integer({ min: 0, max: 700 }),
      size: fc.integer({ min: 40, max: 700 }),
    }),
    fc.record({
      kind: fc.constant("twice" as const),
      first: fc.integer({ min: 0, max: 700 }),
      second: fc.integer({ min: 0, max: 700 }),
    }),
  ) as fc.Arbitrary<Step>,
  { minLength: 1, maxLength: 12 },
);

async function journey(sequence: Step[], options: Options) {
  const f = await mountScroll(options);
  const axis = options.horizontal ? "x" : "y";
  const probe = probeRenders(f.scene);
  const translations = () => [...f.scene.nodes.values()].map((node) => node.fields.translation);
  try {
    const trace: unknown[] = [];
    for (const step of sequence) {
      probe.renders.length = 0;
      const written = early.written;
      if (step.kind === "to") f.scroll.scrollTo({ [axis]: step.offset });
      else if (step.kind === "end") f.scroll.scrollToEnd();
      else if (step.kind === "resize") f.resize(step.size);
      else if (step.kind === "focus") f.focus(step.index);
      else if (step.kind === "both")
        f.root.runSync(() => {
          f.scroll.scrollTo({ [axis]: step.offset });
          f.resize(step.size);
        });
      else
        f.root.runSync(() => {
          f.scroll.scrollTo({ [axis]: step.first });
          f.scroll.scrollTo({ [axis]: step.second });
        });
      await settle(f.root);
      trace.push(normalized(f.scene));
      // What an early write left is already what React's commit leaves.
      // (An indicator that mounts in that render has nothing to compare.)
      if (early.written > written && step.kind !== "both" && probe.renders.length) {
        const first = probe.renders[0].translations;
        expect(first).toEqual(translations().slice(0, first.length));
      }
    }
    return { trace, events: [...f.events] };
  } finally {
    probe.restore();
    f.dispose();
  }
}

describe("differential against the React-only path", () => {
  it("leaves the same native tree and events after random scrolls, resizes and focus moves", async () => {
    let written = 0;
    await fc.assert(
      fc.asyncProperty(
        steps,
        fc.boolean(),
        fc.boolean(),
        async (sequence, indicators, horizontal) => {
          const options = { indicators, horizontal, size: horizontal ? 500 : 400 };
          early.enabled = false;
          const before = await journey(sequence, options);
          early.enabled = true;
          early.written = early.refused = 0;
          const after = await journey(sequence, options);
          written += early.written;
          expect(after.events).toEqual(before.events);
          expect(after.trace).toEqual(before.trace);
        },
      ),
      { numRuns: 40, seed: 20261127 },
    );
    expect(written).toBeGreaterThan(50);
  }, 120_000);

  it("matches for FlatList scrollToOffset, scrollToIndex and scrollToEnd", async () => {
    type ListStep =
      | { kind: "offset"; value: number }
      | { kind: "index"; value: number }
      | { kind: "end" }
      | { kind: "count"; value: number };
    const listSteps = fc.array(
      fc.oneof(
        fc.record({
          kind: fc.constant("offset" as const),
          value: fc.integer({ min: 0, max: 2500 }),
        }),
        fc.record({ kind: fc.constant("index" as const), value: fc.integer({ min: 0, max: 30 }) }),
        fc.record({ kind: fc.constant("end" as const) }),
        fc.record({ kind: fc.constant("count" as const), value: fc.integer({ min: 5, max: 40 }) }),
      ) as fc.Arbitrary<ListStep>,
      { minLength: 1, maxLength: 8 },
    );
    const listJourney = async (sequence: ListStep[]) => {
      const scene = new RecordingSceneGraph();
      const root = createNativeRoot(scene, {
        viewport: { width: 400, height: 300 },
        text: textProvider(scene),
        onError(error) {
          throw error;
        },
      });
      const list: RefObject<FlatListHandle | null> = createRef<FlatListHandle>();
      const events: unknown[] = [];
      let setCount: (count: number) => void = () => undefined;
      function Fixture() {
        const [count, set] = useState(30);
        setCount = set;
        return h(FlatList<{ id: string }>, {
          ref: list,
          data: Array.from({ length: count }, (_, index) => ({ id: `row-${index}` })),
          keyExtractor: (item) => item.id,
          getItemLayout: (_data: unknown, index: number) => ({
            length: 50,
            offset: 50 * index,
            index,
          }),
          style: { width: 200, height: 100 },
          showsVerticalScrollIndicator: false,
          onScroll: (event: ScrollEvent) =>
            events.push(JSON.parse(JSON.stringify(event.nativeEvent))),
          renderItem: ({ item }: { item: { id: string } }) =>
            h(View, { nativeID: item.id, style: { width: 200, height: 50 } }),
        });
      }
      try {
        root.render(h(Fixture));
        await settle(root);
        const trace: unknown[] = [];
        for (const step of sequence) {
          if (step.kind === "offset")
            list.current!.scrollToOffset({ offset: step.value, animated: false });
          else if (step.kind === "index")
            list.current!.scrollToIndex({ index: step.value, animated: false });
          else if (step.kind === "end") list.current!.scrollToEnd({ animated: false });
          else root.runSync(() => setCount(step.value));
          await settle(root);
          trace.push(normalized(scene));
        }
        return { trace, events };
      } finally {
        root.unmount();
      }
    };
    let written = 0;
    await fc.assert(
      fc.asyncProperty(listSteps, async (sequence) => {
        early.enabled = false;
        const before = await listJourney(sequence).catch((error: unknown) => `${error}`);
        early.enabled = true;
        early.written = early.refused = 0;
        const after = await listJourney(sequence).catch((error: unknown) => `${error}`);
        written += early.written;
        expect(after).toEqual(before);
      }),
      { numRuns: 25, seed: 20261127 },
    );
    expect(written).toBeGreaterThan(10);
  }, 120_000);
});
