import { createElement as h, type ReactNode } from "react";
import { expect, it } from "vitest";
import { recordedFontField } from "../testing/recordedFont.fixture";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { normalizedSnapshot, recordingRasters } from "./incrementalCommit.fixture";
import { NativeInput } from "./NativeInput";
import { Pressable, Text, View } from "./primitives";

const textProvider = (scene: RecordingSceneGraph) => ({
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 7 }),
  fontAsset: () => "fixture:/regular.ttf",
  preparedFieldFont: () => scene.root,
  readRetainedFontLineHeight: () => 20,
});
const settle = async (root: ReturnType<typeof createNativeRoot>) => {
  for (let index = 0; index < 4; index++) {
    await root.whenCommitted();
    root.flush();
  }
};

function mount() {
  const scene = new RecordingSceneGraph();
  const input = new NativeInput();
  const rasters = recordingRasters();
  const root = createNativeRoot(scene, {
    viewport: { width: 1920, height: 1080 },
    input,
    graphics: { effects: true, composedMasks: true },
    textRaster: rasters.provider,
    text: textProvider(scene),
  });
  const layouts: Array<[string, number, number]> = [];
  const node = (id: string) => [...scene.nodes.values()].find((entry) => entry.fields.id === id)!;
  const render = async (element: ReactNode) => {
    root.render(element);
    await settle(root);
  };
  return { scene, input, rasters, root, node, render, layouts };
}

const tracked = (id: string, title = `Title ${id}`) =>
  h(Text, { key: id, nativeID: id, style: { width: 200, letterSpacing: 2, fontSize: 20 } }, title);

interface HomeProps {
  readonly hidden: boolean;
  readonly titleA?: string;
  readonly width?: number;
  readonly sibling?: boolean;
  readonly extra?: boolean;
  readonly onLayout?: (event: unknown) => void;
}

/**
 * The elements of the kept screen, made once for each distinct content. An app
 * that keeps a screen mounted under another renders it from memoized
 * components, so React does not touch it when its parent hides it.
 */
const contents = new Map<string, ReactNode>();
const content = ({ titleA = "a", width = 400, extra, onLayout }: HomeProps) => {
  const key = `${titleA}|${width}|${extra}|${onLayout ? String(onLayout) : ""}`;
  let found = contents.get(key);
  if (!found) {
    found = [
      h(View, { key: "measured", nativeID: "measured", style: { width, height: 40 }, onLayout }),
      tracked("a", titleA),
      tracked("b"),
      h(Text, { key: "plain", nativeID: "plain", style: { width: 200 } }, "A plain label"),
      h(Pressable, { key: "card", nativeID: "card", style: { width: 100, height: 100 } }),
      extra ? h(View, { key: "added", nativeID: "added", style: { width: 10, height: 10 } }) : null,
    ];
    contents.set(key, found);
  }
  return found;
};

/** A screen kept under another: a card, tracked titles, a plain label and a measured view. */
const home = (props: HomeProps) =>
  h(
    View,
    { nativeID: "screen", style: { width: 1920, height: 1080 } },
    h(
      View,
      {
        nativeID: "home",
        style: {
          position: "absolute",
          width: 1920,
          height: 1080,
          ...(props.hidden ? { display: "none" } : {}),
        },
      },
      content(props),
    ),
    props.sibling === false
      ? null
      : h(View, { nativeID: "sibling", style: { width: 100, height: 30, marginTop: 5 } }),
    tracked("c"),
  );

const inside = ["measured", "a", "b", "plain", "card", "added"];

/** The native writes that reached a node of the hidden screen. */
const writesTo = (scene: RecordingSceneGraph, ids: readonly string[]) =>
  scene.operations
    .filter(
      (op) => op.operation === "set" && ids.includes(String(scene.nodes.get(op.node)?.fields.id)),
    )
    .map((op) => `${scene.nodes.get(op.node)?.fields.id}.${op.field}`);

async function fresh(props: HomeProps) {
  const f = mount();
  await f.render(home(props));
  const snapshot = normalizedSnapshot(f.scene);
  f.root.unmount();
  f.input.dispose();
  return snapshot;
}

/** The fields of the nodes that are not under the hidden root, by id. */
const outside = (scene: RecordingSceneGraph) =>
  Object.fromEntries(
    ["screen", "sibling", "c"].map((id) => [
      id,
      JSON.stringify(
        Object.fromEntries(
          Object.entries([...scene.nodes.values()].find((n) => n.fields.id === id)!.fields).filter(
            ([field]) => field !== "uri",
          ),
        ),
        recordedFontField,
      ),
    ]),
  );

it("hides a screen by flipping its root: the descendants keep their nodes, fields and bitmaps", async () => {
  const f = mount();
  try {
    await f.render(home({ hidden: false }));
    const acquired = f.rasters.acquired;
    expect(f.rasters.live).toBe(3);
    const before = { a: { ...f.node("a").fields }, card: { ...f.node("card").fields } };
    f.scene.operations.length = 0;
    await f.render(home({ hidden: true }));
    expect(writesTo(f.scene, inside)).toEqual([]);
    expect(
      f.scene.operations
        .filter((op) => op.operation === "set" && op.field === "visible")
        .map((op) => f.scene.nodes.get(op.node)?.fields.id),
    ).toEqual(["home"]);
    // No bitmap of the hidden screen was released or drawn again: the full pass
    // draws the one visible title again, as it always has.
    expect(f.rasters.acquired - acquired).toBeLessThanOrEqual(1);
    expect(f.rasters.live).toBe(3);
    expect(f.node("a").fields).toEqual(before.a);
    expect(f.node("card").fields).toEqual(before.card);
  } finally {
    f.root.unmount();
    f.input.dispose();
  }
});

it("lays siblings out as if the hidden screen were display:none", async () => {
  const f = mount();
  try {
    await f.render(home({ hidden: false }));
    await f.render(home({ hidden: true }));
    const kept = outside(f.scene);
    const g = mount();
    try {
      // A fresh tree whose screen was hidden from the start.
      await g.render(home({ hidden: true }));
      expect(outside(g.scene)).toEqual(kept);
    } finally {
      g.root.unmount();
      g.input.dispose();
    }
  } finally {
    f.root.unmount();
    f.input.dispose();
  }
});

it("costs no field, bitmap or layout work for the hidden descendants while other things change", async () => {
  const f = mount();
  try {
    await f.render(home({ hidden: false }));
    await f.render(home({ hidden: true }));
    const acquired = f.rasters.acquired;
    f.scene.operations.length = 0;
    // A structural change and a text change elsewhere on the screen.
    await f.render(home({ hidden: true, sibling: false }));
    await f.render(home({ hidden: true, sibling: false }));
    expect(writesTo(f.scene, inside)).toEqual([]);
    // Each pass draws the one visible title again; nothing of the hidden screen.
    expect(f.rasters.acquired - acquired).toBeLessThanOrEqual(2);
    expect(f.rasters.live).toBe(3);
  } finally {
    f.root.unmount();
    f.input.dispose();
  }
});

it("uncovers an unchanged screen without writing to, measuring or drawing any descendant", async () => {
  const f = mount();
  try {
    await f.render(home({ hidden: false }));
    await f.render(home({ hidden: true }));
    const acquired = f.rasters.acquired;
    const before = normalizedSnapshot(f.scene);
    f.scene.operations.length = 0;
    await f.render(home({ hidden: false }));
    expect(writesTo(f.scene, inside)).toEqual([]);
    expect(f.rasters.acquired - acquired).toBeLessThanOrEqual(1);
    expect(f.rasters.live).toBe(3);
    // Only the root changed, back to what a screen that was never hidden has.
    expect(normalizedSnapshot(f.scene)).not.toEqual(before);
    expect(normalizedSnapshot(f.scene)).toEqual(await fresh({ hidden: false }));
  } finally {
    f.root.unmount();
    f.input.dispose();
  }
});

it("applies changes made while the screen was hidden when it is shown, as a fresh render has them", async () => {
  const f = mount();
  try {
    await f.render(home({ hidden: false }));
    await f.render(home({ hidden: true }));
    // Data and structure change under the hidden root.
    await f.render(home({ hidden: true, titleA: "A new title", extra: true, width: 500 }));
    // A direct hidden screen does not create its new native children until reveal.
    if (process.env.RNR_TEST_ENGINE === "direct") expect(f.node("added")).toBeUndefined();
    else expect(f.node("added")).toBeDefined();
    await f.render(home({ hidden: false, titleA: "A new title", extra: true, width: 500 }));
    expect(normalizedSnapshot(f.scene)).toEqual(
      await fresh({ hidden: false, titleA: "A new title", extra: true, width: 500 }),
    );
    // And hidden again, then changed to a different size: shown at the new geometry.
    await f.render(home({ hidden: true, titleA: "A new title", extra: true, width: 500 }));
    await f.render(home({ hidden: false, titleA: "A new title", extra: true, width: 300 }));
    expect(normalizedSnapshot(f.scene)).toEqual(
      await fresh({ hidden: false, titleA: "A new title", extra: true, width: 300 }),
    );
  } finally {
    f.root.unmount();
    f.input.dispose();
  }
});

it("reports layout only while shown, and only for rectangles that differ from the last one published", async () => {
  const f = mount();
  const reported: number[] = [];
  const onLayout = (event: unknown) =>
    reported.push(
      (event as { nativeEvent: { layout: { width: number } } }).nativeEvent.layout.width,
    );
  try {
    await f.render(home({ hidden: false, onLayout }));
    expect(reported).toEqual([400]);
    await f.render(home({ hidden: true, onLayout }));
    await f.render(home({ hidden: true, onLayout, sibling: false }));
    // A covered screen is not told that it collapsed.
    expect(reported).toEqual([400]);
    await f.render(home({ hidden: false, onLayout, sibling: false }));
    expect(reported).toEqual([400]);
    // A change of geometry while hidden is reported when it is shown.
    await f.render(home({ hidden: true, onLayout, width: 500 }));
    expect(reported).toEqual([400]);
    await f.render(home({ hidden: false, onLayout, width: 500 }));
    expect(reported).toEqual([400, 500]);
  } finally {
    f.root.unmount();
    f.input.dispose();
  }
});

it("keeps hidden controls out of focus and gives them back when shown", async () => {
  const f = mount();
  try {
    await f.render(home({ hidden: false }));
    expect(f.input.isTargetEnabled("card")).toBe(true);
    await f.render(home({ hidden: true }));
    expect(f.input.isTargetEnabled("card")).toBe(false);
    await f.render(home({ hidden: false }));
    expect(f.input.isTargetEnabled("card")).toBe(true);
  } finally {
    f.root.unmount();
    f.input.dispose();
  }
});

it("keeps a screen under a pushed one at no cost, and uncovers it on pop", async () => {
  const homeScreen = h(
    View,
    { key: "home", nativeID: "home-screen", style: { flex: 1 } },
    tracked("a"),
    tracked("b"),
    h(Pressable, { nativeID: "card", style: { width: 100, height: 100 } }),
  );
  const detail = h(View, { key: "detail", nativeID: "detail", style: { flex: 1 } }, tracked("d"));
  const stack = (items: ReactNode[]) =>
    h(
      View,
      { style: { width: 1920, height: 1080 } },
      items.map((item, index) =>
        h(
          View,
          { key: index, style: { flex: 1, display: index === items.length - 1 ? "flex" : "none" } },
          item,
        ),
      ),
    );
  const f = mount();
  try {
    await f.render(stack([homeScreen]));
    expect(f.input.isTargetEnabled("card")).toBe(true);
    const before = { ...f.node("a").fields };
    const acquired = f.rasters.acquired;
    f.scene.operations.length = 0;
    await f.render(stack([homeScreen, detail]));
    expect(writesTo(f.scene, ["a", "b", "card"])).toEqual([]);
    expect(f.input.isTargetEnabled("card")).toBe(false);
    // Only the pushed screen is drawn.
    expect(f.rasters.acquired - acquired).toBe(1);
    f.scene.operations.length = 0;
    await f.render(stack([homeScreen]));
    expect(writesTo(f.scene, ["a", "b", "card"])).toEqual([]);
    expect(f.node("a").fields).toEqual(before);
    expect(f.input.isTargetEnabled("card")).toBe(true);
  } finally {
    f.root.unmount();
    f.input.dispose();
  }
});
