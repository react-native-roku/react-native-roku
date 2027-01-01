import { createElement as h, type ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import type { SystemLabelSize } from "../layout/textLayout";
import type { TextRasterLease } from "../graphics/textRaster.types";
import { coveredCollectionLayouts, collectionSpace } from "../react-native/nativeLayout";
import { NativeInput } from "../react-native/NativeInput";
import { DirectScene } from "./scene";
import { createDirectReconciler } from "./reconciler";
import { createDirectRoot } from "./root";

const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 18, width: (s: string) => s.length * 8 }),
};
const box = { width: 200, height: 100 };
const screen = (hidden: boolean, children: ReactNode) =>
  h(
    "group",
    { layout: { style: hidden ? { ...box, display: "none" } : box }, fields: { id: "screen" } },
    children,
  );
const item = (key: string, color: string) =>
  h("rectangle", { key, fields: { id: key, color }, layout: { style: { width: 2, height: 2 } } });

it("G6 coalesces hidden paint edits and reveals only the changed leaf at 500 and 5,000 siblings", () => {
  const counts = [];
  for (const size of [500, 5000]) {
    const port = new RecordingSceneGraph(),
      scene = new DirectScene(port, { viewport: box, text }),
      root = createDirectReconciler(scene);
    const stable = Array.from({ length: size }, (_, i) => item(String(i), "grey"));
    const render = (hidden: boolean, color: string) =>
      root.render(screen(hidden, [item("edited", color), ...stable]));
    try {
      render(false, "red");
      const host = port.root.children[0],
        leaf = host.children[0];
      render(true, "red");
      expect(host.fields.visible).toBe(false);
      port.operations.length = 0;
      for (const color of ["cyan", "blue", "green"]) {
        render(true, color);
        expect([scene.visits, scene.writes, scene.lastSolves, scene.layout.visits]).toEqual([
          0, 0, 0, 0,
        ]);
      }
      expect(port.operations).toEqual([]);
      expect(leaf.fields.color).toBe("red");
      render(false, "green");
      expect(host.fields.visible).toBe(true);
      expect(host.children[0]).toBe(leaf);
      expect(leaf.fields.color).toBe("green");
      counts.push([scene.visits, scene.writes, scene.lastSolves, scene.layout.visits]);
    } finally {
      root.unmount();
    }
  }
  expect(counts[0]).toEqual(counts[1]);
  expect(counts[0].slice(0, 3)).toEqual([2, 2, 1]);
  expect(counts[0][3]).toBeLessThanOrEqual(4);
});

it("holds insertions, removals and same-turn cover edits until a nested screen is visible", () => {
  const port = new RecordingSceneGraph(),
    scene = new DirectScene(port, { viewport: box, text }),
    root = createDirectReconciler(scene);
  const render = (outer: boolean, inner: boolean, edit: boolean) =>
    root.render(
      screen(
        outer,
        screen(inner, [
          item("stay", edit ? "green" : "red"),
          item(edit ? "added" : "removed", "blue"),
        ]),
      ),
    );
  try {
    render(false, false, false);
    const outer = port.root.children[0],
      inner = outer.children[0],
      keep = inner.children[0],
      removed = inner.children[1];
    render(true, false, true);
    expect(keep.fields.color).toBe("red");
    expect(inner.children).toEqual([keep, removed]);
    port.operations.length = 0;
    render(true, true, true);
    expect(port.operations).toEqual([]);
    render(false, true, true);
    expect(inner.fields.visible).toBe(false);
    expect(inner.children).toEqual([keep, removed]);
    render(false, false, true);
    expect(inner.children[0]).toBe(keep);
    expect(keep.fields.color).toBe("green");
    expect(inner.children[1].fields.id).toBe("added");
    expect(port.nodes.has(removed.id)).toBe(false);
  } finally {
    root.unmount();
  }
  expect(port.nodes.size).toBe(1);
});

it("holds a ready bitmap under a hidden screen, then writes it once without acquiring twice", async () => {
  const port = new RecordingSceneGraph();
  let resolve!: (lease: TextRasterLease) => void;
  const acquire = vi.fn(() => new Promise<TextRasterLease>((r) => (resolve = r)));
  const scene = new DirectScene(port, {
      viewport: box,
      text,
      textRaster: { acquire, dispose() {} },
    }),
    root = createDirectReconciler(scene);
  const bitmap = h(
    "poster",
    { layout: { textRaster: true, style: { width: 100, height: 30 } } },
    "Text",
  );
  const release = vi.fn();
  try {
    root.render(screen(false, bitmap));
    const label = port.root.children[0].children[0];
    root.render(screen(true, bitmap));
    port.operations.length = 0;
    resolve({ image: { uri: "tmp:/held", width: 100, height: 30, inset: 0 }, release });
    for (let i = 0; i < 4; i++) await Promise.resolve();
    expect(port.operations).toEqual([]);
    expect(label.fields.rnrBitmap).toBeUndefined();
    root.render(screen(false, bitmap));
    expect(label.fields.rnrBitmap).toMatchObject({ uri: "tmp:/held" });
    expect(acquire).toHaveBeenCalledTimes(1);
  } finally {
    root.unmount();
  }
  expect(release).toHaveBeenCalledTimes(1);
});

it.each([false, true])(
  "only primes an unchanged independent mask while covered (resize: %s)",
  async (resize) => {
    const port = new RecordingSceneGraph();
    const resolve: Array<(lease: TextRasterLease) => void> = [];
    const acquirePixels = vi.fn(
      () => new Promise<TextRasterLease>((accept) => resolve.push(accept)),
    );
    const onMaskBitmap = vi.fn();
    const scene = new DirectScene(port, {
      viewport: box,
      text,
      textRaster: { acquire: vi.fn(), acquirePixels, resumeQueued() {}, dispose() {} },
    });
    const root = createDirectReconciler(scene);
    const render = (hidden: boolean, width: number) =>
      root.render(
        screen(
          hidden,
          h("maskGroup", {
            layout: {
              style: { width, height: 30 },
              radiusStyle: { borderRadius: 4 },
              composedMask: true,
              onMaskBitmap,
            },
          }),
        ),
      );
    const lease = {
      image: { uri: "tmp:/retained-mask", width: 100, height: 30, inset: 0 },
      release: vi.fn(),
    };
    try {
      render(false, 100);
      const owner = port.root.children[0];
      const mask = owner.children[0];
      render(true, resize ? 90 : 100);
      port.operations.length = 0;
      resolve[0](lease);
      for (let i = 0; i < 4; i++) await Promise.resolve();
      expect(owner.fields.visible).toBe(false);
      if (resize) {
        expect(port.operations).toEqual([]);
        expect(onMaskBitmap).not.toHaveBeenCalled();
        render(false, 90);
        expect(mask.fields.maskUri).toBeUndefined();
        expect(acquirePixels).toHaveBeenCalledTimes(2);
      } else {
        expect(port.operations).toEqual([
          { operation: "set", node: mask.id, field: "maskSize", value: [100, 30] },
          { operation: "set", node: mask.id, field: "maskUri", value: "tmp:/retained-mask" },
        ]);
        expect(onMaskBitmap).toHaveBeenCalledExactlyOnceWith(100, 30);
        port.operations.length = 0;
        render(false, 100);
        expect(
          port.operations.some(
            (operation) => operation.operation === "set" && operation.field === "maskUri",
          ),
        ).toBe(false);
        expect(mask.fields.maskUri).toBe("tmp:/retained-mask");
        expect(acquirePixels).toHaveBeenCalledTimes(1);
      }
    } finally {
      root.unmount();
    }
    expect(lease.release).toHaveBeenCalledOnce();
  },
);

it("keeps a child moved out of a retiring panel in the same commit", () => {
  const port = new RecordingSceneGraph();
  const scene = new DirectScene(port, { viewport: box, text });
  const panel = scene.create("group", { layout: { style: box } });
  const next = scene.create("group", { layout: { style: box } });
  const moving = scene.create("rectangle", {
    layout: { style: { width: 20, height: 20 } },
  });
  scene.insert(scene.root, panel);
  scene.insert(scene.root, next);
  scene.insert(panel, moving);
  scene.flush();
  const ref = moving.ref,
    layout = moving.layout!;
  try {
    scene.remove(scene.root, panel);
    scene.insert(next, moving);
    scene.flush();
    expect(moving.ref).toBe(ref);
    expect(moving.layout).toBe(layout);
    expect(layout.parent).toBe(next.layout);
    scene.update(moving, { layout: { style: { width: 37, height: 30 } } });
    scene.flush();
    expect(layout.rect).toMatchObject({ width: 37, height: 30 });
  } finally {
    scene.remove(scene.root, next);
    scene.flush();
    scene.layout.dispose();
  }
  expect(port.nodes.size).toBe(1);
});

it("moves an existing host across a hidden boundary without leaving it visible at the old parent", () => {
  const port = new RecordingSceneGraph(),
    scene = new DirectScene(port, { viewport: box, text });
  const live = scene.create("group", { layout: { style: box } }),
    hidden = scene.create("group", { layout: { style: { ...box, display: "none" } } });
  const moving = scene.create("rectangle", {
    fields: { color: "red" },
    layout: { style: { width: 2, height: 2 } },
  });
  scene.insert(scene.root, live);
  scene.insert(scene.root, hidden);
  scene.insert(live, moving);
  scene.flush();
  const ref = moving.ref;
  try {
    scene.insert(hidden, moving);
    scene.flush();
    expect(port.root.children[0].children).toHaveLength(0);
    expect(moving.ref).toBe(ref);
    scene.update(moving, { fields: { color: "blue" }, layout: { style: { width: 2, height: 2 } } });
    scene.flush();
    expect(scene.visits).toBe(0);
    scene.insert(live, moving);
    scene.flush();
    expect(port.root.children[0].children[0]).toBe(ref);
    expect(port.root.children[0].children[0].fields.color).toBe("blue");
  } finally {
    scene.remove(scene.root, live);
    scene.remove(scene.root, hidden);
    scene.flush();
    scene.layout.dispose();
  }
  expect(port.nodes.size).toBe(1);
});

it("materializes an initially hidden screen once, using the latest text and child order", () => {
  const port = new RecordingSceneGraph(),
    scene = new DirectScene(port, { viewport: box, text }),
    root = createDirectReconciler(scene);
  const title = (value: string) => h("label", { key: "text", layout: { scalarText: value } });
  try {
    root.render(screen(true, [item("obsolete", "red"), title("old")]));
    const owner = port.root.children[0];
    expect(owner.children).toHaveLength(0);
    port.operations.length = 0;
    root.render(screen(true, [title("latest"), item("new", "blue")]));
    expect(port.operations).toEqual([]);
    root.render(screen(false, [title("latest"), item("new", "blue")]));
    expect(owner.children.map((n) => n.fields.text ?? n.fields.id)).toEqual(["latest", "new"]);
  } finally {
    root.unmount();
  }
});

it("retires pending removals and their bitmap leases when an entire covered screen unmounts", async () => {
  const port = new RecordingSceneGraph(),
    release = vi.fn();
  const scene = new DirectScene(port, {
    viewport: box,
    text,
    textRaster: {
      acquire: async () => ({
        image: { uri: "tmp:/leased", width: 10, height: 20, inset: 0 },
        release,
      }),
      dispose() {},
    },
  });
  const root = createDirectReconciler(scene),
    label = h("poster", { layout: { textRaster: true, style: { width: 10, height: 20 } } }, "A");
  root.render(screen(false, label));
  for (let i = 0; i < 4; i++) await Promise.resolve();
  root.render(screen(true, label));
  port.operations.length = 0;
  root.render(screen(true, null));
  expect(port.operations).toEqual([]);
  root.unmount();
  expect(port.nodes.size).toBe(1);
  expect(release).toHaveBeenCalledTimes(1);
});

it("releases labels when a covered screen unmounts during bounded preparation", () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const viewport = { width: 800, height: 600 };
  const port = new RecordingSceneGraph();
  const scene = new DirectScene(port, { viewport, text });
  const root = createDirectReconciler(scene);
  const render = (covered: boolean, labelsPerRow: number) =>
    root.render(
      h(
        "group",
        { layout: { style: { ...viewport, display: covered ? "none" : "flex" } } },
        Array.from({ length: 8 }, (_, row) =>
          h(
            "group",
            { key: row, layout: { style: { width: 800, height: 25, flexDirection: "row" } } },
            Array.from({ length: labelsPerRow }, (_, index) =>
              h("label", {
                key: index === 0 ? labelsPerRow : index,
                layout: { scalarText: `Label ${row}/${index}`, style: { width: 100, height: 20 } },
              }),
            ),
          ),
        ),
      ),
    );
  try {
    render(false, 1);
    render(true, 5);
    const owner = scene.root.children[0];
    if (owner.kind !== "element") throw Error("Expected a screen element");
    scene.prepareCollectionUnderCover(owner);
    vi.advanceTimersByTime(32);
    expect(port.root.children[0].fields.visible).toBe(false);
  } finally {
    root.unmount();
    vi.useRealTimers();
  }
  expect([...port.nodes.values()].map((node) => node.type)).toEqual(["root"]);
});

it.each([false, true])(
  "retains a moved subtree when its old parent retires in the same commit (paint wrapper %s)",
  (paintWrapper) => {
    const port = new RecordingSceneGraph(),
      scene = new DirectScene(port, { viewport: box, text });
    const live = scene.create("group", { layout: { style: box } }),
      hidden = scene.create("group", { layout: { style: { ...box, display: "none" } } });
    const moving = scene.create("group", {
      layout: paintWrapper ? { paintWrapper: true } : { style: { width: 40, height: 30 } },
    });
    const child = scene.create("rectangle", {
      fields: { color: "red" },
      layout: { style: { width: "50%", height: 10 } },
    });
    scene.insert(scene.root, live);
    scene.insert(scene.root, hidden);
    scene.insert(live, moving);
    scene.insert(moving, child);
    scene.flush();
    const ref = moving.ref;
    scene.insert(hidden, moving);
    scene.remove(scene.root, live);
    scene.flush();
    scene.update(hidden, { layout: { style: box } });
    scene.flush();
    expect(port.root.children[0].children[0]).toBe(ref);
    expect(port.root.children[0].children[0].children[0].fields.width).toBe(
      paintWrapper ? 100 : 20,
    );
    scene.remove(scene.root, hidden);
    scene.flush();
    scene.layout.dispose();
    expect(port.nodes.size).toBe(1);
  },
);

it("drops a completed hidden raster if its text has been superseded before the reveal", async () => {
  const port = new RecordingSceneGraph();
  const replies: ((lease: TextRasterLease) => void)[] = [];
  const scene = new DirectScene(port, {
      viewport: box,
      text,
      textRaster: { acquire: () => new Promise((r) => replies.push(r)), dispose() {} },
    }),
    root = createDirectReconciler(scene);
  const heading = (s: string) =>
    h("poster", { layout: { textRaster: true, style: { width: 100, height: 30 } } }, s);
  const oldRelease = vi.fn(),
    newRelease = vi.fn();
  try {
    root.render(screen(false, heading("A")));
    root.render(screen(true, heading("A")));
    port.operations.length = 0;
    replies[0]({ image: { uri: "old", width: 100, height: 30, inset: 0 }, release: oldRelease });
    for (let i = 0; i < 4; i++) await Promise.resolve();
    root.render(screen(true, heading("B")));
    expect(port.operations).toEqual([]);
    root.render(screen(false, heading("B")));
    const label = port.root.children[0].children[0];
    expect(label.fields.text).toBe("B");
    expect(label.fields.rnrBitmap).toBeUndefined();
    expect(oldRelease).toHaveBeenCalledTimes(1);
    expect(replies).toHaveLength(2);
    replies[1]({ image: { uri: "new", width: 100, height: 30, inset: 0 }, release: newRelease });
    for (let i = 0; i < 4; i++) await Promise.resolve();
    expect(label.fields.rnrBitmap).toMatchObject({ uri: "new" });
  } finally {
    root.unmount();
  }
  expect(newRelease).toHaveBeenCalledTimes(1);
});

it("applies a resolved system font fit only after its screen is visible", async () => {
  const port = new RecordingSceneGraph();
  let settle!: (value: SystemLabelSize[]) => void;
  const measureSystemLabels = vi.fn(
    () =>
      new Promise<SystemLabelSize[]>((resolve) => {
        settle = resolve;
      }),
  );
  const scene = new DirectScene(port, {
    viewport: box,
    text: {
      prepare() {},
      metrics: () => ({ lineHeight: 20, width: (value) => value.length * 8 }),
      nativeLabelFont: () => "font:SmallSystemFont",
      measureSystemLabels,
    },
  });
  const root = createDirectReconciler(scene);
  const child = h("label", {
    layout: { scalarText: "Play", style: { width: 80, height: 20, fontSize: 16 } },
  });
  try {
    root.render(screen(false, child));
    const label = port.root.children[0].children[0];
    root.render(screen(true, child));
    port.operations.length = 0;
    settle([{ width: 100, height: 40 }]);
    await Promise.resolve();
    await Promise.resolve();
    expect(port.operations).toEqual([]);
    root.render(screen(false, child));
    expect(label.fields).toMatchObject({ width: 160, scale: [0.5, 0.5] });
    expect(measureSystemLabels).toHaveBeenCalledTimes(1);
  } finally {
    root.unmount();
  }
});

it.each([
  { earlyReveal: false, collection: true },
  { earlyReveal: true, collection: true },
  { earlyReveal: true, collection: false },
])(
  "prepares a fixed screen and restores child order (early reveal: $earlyReveal, collection: $collection)",
  async ({ earlyReveal, collection }) => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const port = new RecordingSceneGraph();
    const scene = new DirectScene(port, { viewport: box, text });
    const root = createDirectReconciler(scene);
    try {
      root.render(screen(false, [item("original", "red")]));
      const host = port.root.children[0];
      const original = host.children[0];
      const ids = ["original", ...Array.from({ length: 60 }, (_, i) => "queued-" + i)];
      const revised = ids.map((id) => item(id, id === "original" ? "red" : "blue"));
      root.render(screen(true, revised));
      const logicalScreen = scene.root.children[0];
      if (logicalScreen.kind !== "element") throw new Error("Expected a screen element");
      if (collection) expect(scene.prepareCollectionUnderCover(logicalScreen)).toBe(false);
      expect(host.fields.visible).toBe(false);
      expect(host.children).toEqual([original]);

      port.operations.length = 0;
      await vi.advanceTimersByTimeAsync(16);
      expect(host.fields.visible).toBe(false);
      expect(
        port.operations.filter(({ operation }) => operation === "create").length,
      ).toBeLessThanOrEqual(24);
      expect(host.children.length).toBeGreaterThan(1);
      if (!earlyReveal) {
        await vi.advanceTimersByTimeAsync(500);
        expect(host.fields.visible).toBe(false);
        expect(host.children.map((node) => node.fields.id)).toEqual(ids);
      }
      const firstPrepared = host.children[1];

      port.operations.length = 0;
      root.render(screen(false, revised));
      expect(host.fields.visible).toBe(true);
      expect(host.children[0]).toBe(original);
      expect(host.children[1]).toBe(firstPrepared);
      expect(port.operations.some(({ operation }) => operation === "create")).toBe(
        earlyReveal && !collection,
      );
      const hasRemainder = earlyReveal && collection;
      if (hasRemainder) {
        expect(host.children.length).toBeLessThan(ids.length);
        const visible = [item("original", "green"), ...revised.slice(1)];
        root.render(screen(false, visible));
        expect(original.fields.color).toBe("green");
        expect(host.children.length).toBeLessThan(ids.length);
      }
      port.operations.length = 0;
      await vi.advanceTimersByTimeAsync(16);
      const nextCreates = port.operations.filter(({ operation }) => operation === "create").length;
      expect(nextCreates).toBeLessThanOrEqual(24);
      if (hasRemainder) expect(nextCreates).toBeGreaterThan(0);
      await vi.advanceTimersByTimeAsync(500);
      if (!hasRemainder) expect(port.operations).toEqual([]);
      expect(host.children.map((node) => node.fields.id)).toEqual(ids);
      expect(host.children[0]).toBe(original);
      expect(host.children[1]).toBe(firstPrepared);
    } finally {
      root.unmount();
      vi.useRealTimers();
    }
  },
);

it.each([false, true])(
  "bounds covered group retirement even on early reveal (%s)",
  async (early) => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const port = new RecordingSceneGraph();
    const scene = new DirectScene(port, { viewport: box, text });
    const root = createDirectReconciler(scene);
    const keep = item("keep", "green");
    const rows = Array.from({ length: 6 }, (_, row) =>
      h(
        "group",
        { key: row, layout: { style: box } },
        Array.from({ length: 10 }, (_, i) => item(row + "-" + i, "red")),
      ),
    );
    const group = h("group", { key: "removed", layout: { style: box } }, rows);
    try {
      root.render(screen(false, [keep, group]));
      const original = port.root.children[0].children[0];
      root.render(screen(true, [keep, group]));
      root.render(screen(true, [keep]));
      for (let turn = 0; turn < (early ? 1 : 3); turn++) {
        const before = port.nodes.size;
        await vi.advanceTimersByTimeAsync(16);
        expect(before - port.nodes.size).toBeGreaterThan(0);
        expect(before - port.nodes.size).toBeLessThanOrEqual(24);
      }
      if (!early) expect(port.nodes.size).toBe(3);
      root.render(screen(false, [keep]));
      expect(port.root.children[0].children).toEqual([original]);
      expect(port.nodes.size).toBe(3);
    } finally {
      root.unmount();
      vi.useRealTimers();
    }
  },
);

it("keeps list anchors mounted across an early reveal during bounded preparation", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const port = new RecordingSceneGraph();
  const scene = new DirectScene(port, { viewport: box, text });
  const root = createDirectReconciler(scene);
  const space = { horizontal: false, viewport: 100, before: false, after: "unmounted" };
  const spacer = (id: string) =>
    h("group", {
      key: id,
      fields: { id },
      layout: { style: { height: 5, [collectionSpace]: space } },
    });
  const rows = [
    spacer("before"),
    ...Array.from({ length: 60 }, (_, i) => item("row-" + i, "red")),
    spacer("after"),
  ];
  try {
    root.render(screen(false, null));
    root.render(screen(true, rows));
    const owner = scene.root.children[0];
    if (owner.kind !== "element") throw new Error("Expected a screen element");
    scene.prepareCollectionUnderCover(owner);
    await vi.advanceTimersByTimeAsync(16);
    const host = port.root.children[0];
    const anchor = host.children[0];
    expect(anchor?.fields.id).toBe("before");
    expect(host.children.length).toBeLessThan(rows.length);
    root.render(screen(false, rows));
    await vi.advanceTimersByTimeAsync(500);
    expect(host.children[0]).toBe(anchor);
    expect(host.children.slice(1, -1).map((child) => child.fields.id)).toEqual(
      Array.from({ length: 60 }, (_, i) => "row-" + i),
    );
    expect(host.children.at(-1)?.fields.id).toBe("after");
  } finally {
    root.unmount();
    vi.useRealTimers();
  }
});

it("delivers a prepared child's public layout event once after reveal", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const port = new RecordingSceneGraph();
  const root = createDirectRoot(port, { viewport: box, text });
  const onLayout = vi.fn();
  const queued = h("rectangle", {
    key: "measured",
    layout: { style: { width: 20, height: 10 }, onLayout },
    fields: { id: "measured" },
  });
  const original = item("original", "red");
  try {
    root.render(screen(false, original));
    await root.whenCommitted();
    root.render(screen(true, [original, queued]));
    await vi.advanceTimersByTimeAsync(500);
    expect(port.root.children[0].children[1]?.fields.id).toBe("measured");
    expect(onLayout).not.toHaveBeenCalled();

    root.render(screen(false, [original, queued]));
    await root.whenCommitted();
    expect(onLayout).toHaveBeenCalledExactlyOnceWith({
      nativeEvent: { layout: { x: 0, y: 2, width: 20, height: 10 } },
    });
  } finally {
    await root.unmount();
    vi.useRealTimers();
  }
});

it("removes a leaf before its parent when the parent goes as the screen is shown again", () => {
  const port = new RecordingSceneGraph(),
    scene = new DirectScene(port, { viewport: box, text }),
    root = createDirectReconciler(scene);
  const card = (children: ReactNode) =>
    h("group", { key: "card", fields: { id: "card" }, layout: { style: box } }, children);
  try {
    root.render(screen(false, [card(item("leaf", "red")), item("stay", "blue")]));
    root.render(screen(true, [card(null), item("stay", "blue")]));
    root.render(screen(false, [item("stay", "blue")]));
    expect(port.root.children[0].children.map((child) => child.fields.id)).toEqual(["stay"]);
    expect([...port.nodes.values()].some((node) => node.fields.id === "leaf")).toBe(false);
  } finally {
    root.unmount();
  }
  expect(port.nodes.size).toBe(1);
});

it("removes a leaf before its parent when the parent goes as their owner leaves the screen", () => {
  const port = new RecordingSceneGraph(),
    scene = new DirectScene(port, { viewport: box, text });
  const make = (type: string, id: string) =>
    scene.create(type, { fields: { id }, layout: { style: box } });
  const [hidden, owner, card, leaf] = ["hidden", "owner", "card", "leaf"].map((id) =>
    make("group", id),
  );
  scene.insert(scene.root, hidden);
  scene.insert(hidden, owner);
  scene.insert(owner, card);
  scene.insert(card, leaf);
  scene.flush();
  scene.update(hidden, {
    fields: { id: "hidden" },
    layout: { style: { ...box, display: "none" } },
  });
  scene.remove(card, leaf);
  scene.flush();
  scene.remove(owner, card);
  scene.insert(scene.root, owner);
  scene.flush();
  expect(port.root.children.map((child) => child.fields.id)).toEqual(["hidden", "owner"]);
  expect(port.root.children[1].children).toEqual([]);
  expect(port.nodes.size).toBe(3);
});

it("cancels covered work waiting for input when its last screen unmounts", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const input = new NativeInput();
  const pending = vi.spyOn(input, "inputPending", "get").mockReturnValue(true);
  const unsubscribe = vi.fn();
  const activity = vi.spyOn(input, "subscribeActivity").mockReturnValue(unsubscribe);
  const port = new RecordingSceneGraph();
  const scene = new DirectScene(port, { viewport: box, text, input });
  const root = createDirectReconciler(scene);
  try {
    root.render(screen(false, item("base", "red")));
    root.render(screen(true, [item("base", "red"), item("waiting", "blue")]));
    await vi.advanceTimersByTimeAsync(32);
    expect(activity).toHaveBeenCalledTimes(1);
    expect(port.root.children[0].children).toHaveLength(1);
    root.render(null);
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(port.nodes.size).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    pending.mockRestore();
    activity.mockRestore();
    root.unmount();
    input.dispose();
    vi.useRealTimers();
  }
});

it.each([
  { offset: 0, count: 1, deferred: true, scrollAfter: false },
  { offset: 0, count: 1, deferred: true, scrollAfter: true },
  { offset: -10, count: 1, deferred: false, scrollOnReveal: true },
  { offset: -20, count: 1, deferred: false },
  { offset: 0, count: 0, deferred: false },
])(
  "keeps nested trailing cell work bounded on reveal ($offset, $count)",
  async ({ offset, count, deferred, scrollAfter, scrollOnReveal }) => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const port = new RecordingSceneGraph();
    const scene = new DirectScene(port, { viewport: box, text });
    const root = createDirectReconciler(scene);
    const onLayout = vi.fn();
    coveredCollectionLayouts.set(onLayout, () => {});
    const cell = (key: string, children: ReactNode) =>
      h(
        "group",
        {
          key,
          layout: { layoutOnlyCell: true, style: { width: 200, height: 100, flexShrink: 0 } },
        },
        h("group", { layout: { style: box } }, children),
      );
    const focusScroll = {
      horizontal: true,
      inferred: false,
      plan: () => 0,
      extents: () => ({ viewport: 200, content: 400 }),
    };
    const view = (hide: boolean, length: number, x = offset) =>
      screen(
        hide,
        h(
          "group",
          { layout: { onLayout, style: { ...box, overflow: "hidden" } } },
          h(
            "group",
            {
              layout: {
                style: { width: 400, height: 100, flexDirection: "row", flexShrink: 0 },
                scrollTranslation: [x, 0],
                focusScroll,
              },
            },
            count ? cell("leading", item("first", "green")) : null,
            cell(
              "trailing",
              Array.from({ length }, (_, i) => item("entry-" + i, "red")),
            ),
          ),
        ),
      );
    try {
      const initial = scrollOnReveal ? 0 : offset;
      root.render(view(false, 1, initial));
      root.render(view(true, 1, initial));
      root.render(view(true, 80, initial));
      await vi.advanceTimersByTimeAsync(16);
      const content = port.root.children[0].children[0].children[0].children[count];
      const original = content.children[0];
      const prepared = content.children.length;
      expect(prepared).toBeGreaterThan(1);
      expect(prepared).toBeLessThanOrEqual(25);
      root.render(view(false, 80));
      expect(content.children.length).toBe(deferred ? prepared : 80);
      if (scrollAfter) {
        root.render(view(false, 80, -20));
        expect(content.children.length).toBe(80);
      }
      await vi.advanceTimersByTimeAsync(500);
      expect(content.children[0]).toBe(original);
      expect(content.children.map((child) => child.fields.id)).toEqual(
        Array.from({ length: 80 }, (_, i) => "entry-" + i),
      );
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      root.unmount();
      vi.useRealTimers();
    }
  },
);
