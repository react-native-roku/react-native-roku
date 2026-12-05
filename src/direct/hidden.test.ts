import { createElement as h, type ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import type { SystemLabelSize } from "../layout/textLayout";
import { TextRasterCache } from "../graphics/TextRasterCache";
import type { TextRasterLease } from "../graphics/textRaster.types";
import { DirectScene } from "./scene";
import { createDirectReconciler } from "./reconciler";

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
  { prioritizeVisible: false, dwell: false },
  { prioritizeVisible: true, dwell: false },
  { prioritizeVisible: true, dwell: true },
])(
  "gives Detail raster precedence and keeps Home ready when there is a quiet dwell ($prioritizeVisible, $dwell)",
  async ({ prioritizeVisible, dwell }) => {
    const port = new RecordingSceneGraph();
    const started: string[] = [];
    const drawMs = 160;
    let elapsed = 0;
    let finish: (() => void) | undefined;
    let tail = Promise.resolve();
    const raster = new TextRasterCache(
      {
        draw(specs, name) {
          const job = tail.then(
            () =>
              new Promise<string>((resolve) => {
                started.push(specs[0].commands[0].text);
                finish = () => resolve(`tmp:/${name}`);
              }),
          );
          tail = job.then(() => undefined);
          return job;
        },
        async mask() {
          throw Error("Expected native text drawing");
        },
        async write() {
          throw Error("Expected native text drawing");
        },
        async delete() {},
        dispose() {
          finish?.();
        },
      },
      undefined,
      undefined,
      prioritizeVisible,
    );
    const acquisitions = vi.spyOn(raster, "acquire");
    const scene = new DirectScene(port, {
      viewport: { width: 400, height: 250 },
      text: {
        prepare() {},
        metrics: () => ({ lineHeight: 16, width: (value) => value.length * 8 }),
      },
      textRaster: raster,
    });
    const root = createDirectReconciler(scene);
    const label = (text: string, key = text) =>
      h("poster", { key, layout: { textRaster: true, style: { width: 320, height: 30 } } }, text);
    const render = (open: boolean) =>
      root.render(
        h(
          "group",
          null,
          h(
            "group",
            { key: "home", layout: { style: { display: open ? "none" : "flex" } } },
            label("In flight"),
            label("Home next"),
            label("Shared"),
          ),
          open && h("group", { key: "detail" }, label("Shared"), label("Detail")),
        ),
      );
    const turn = () => new Promise<void>((resolve) => setImmediate(resolve));
    const reply = async () => {
      expect(finish).toBeTypeOf("function");
      const current = finish!;
      finish = undefined;
      elapsed += drawMs;
      current();
      await turn();
    };
    try {
      if (dwell) vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      render(false);
      await turn();
      expect(started).toEqual(["In flight"]);
      render(true);
      await turn();
      expect(acquisitions).toHaveBeenCalledTimes(5);
      // Detail's shared label joins the already pending Home entry.
      expect(raster.diagnostics().entries).toBe(4);
      expect(raster.diagnostics().bytes).toBe(200_192);
      expect(started).toEqual(["In flight"]);
      await reply();
      if (!prioritizeVisible) await reply();
      expect(started.at(-1)).toBe("Shared");
      await reply();
      expect(started.at(-1)).toBe("Detail");
      await reply();
      expect(started).toEqual(
        prioritizeVisible
          ? ["In flight", "Shared", "Detail"]
          : ["In flight", "Home next", "Shared", "Detail"],
      );
      expect(raster.diagnostics().pending).toBe(prioritizeVisible ? 1 : 0);
      expect(elapsed).toBe((prioritizeVisible ? 3 : 4) * drawMs);
      if (dwell) {
        port.operations.length = 0;
        await vi.advanceTimersByTimeAsync(499);
        expect(started.at(-1)).toBe("Detail");
        await vi.advanceTimersByTimeAsync(1);
        expect(started.at(-1)).toBe("Home next");
        await reply();
        expect(port.operations).toEqual([]);
        expect(raster.diagnostics().pending).toBe(0);
      }
      const backAt = elapsed;
      render(false);
      await turn();
      if (prioritizeVisible && !dwell) {
        expect(started).toEqual(["In flight", "Shared", "Detail", "Home next"]);
        await reply();
      }
      expect(raster.diagnostics().pending).toBe(0);
      expect(elapsed - backAt).toBe(prioritizeVisible && !dwell ? drawMs : 0);
      expect(
        port.root.children[0].children[0].children.every((node) => node.fields.rnrBitmap),
      ).toBe(true);
    } finally {
      root.unmount();
      raster.dispose();
      if (dwell) vi.useRealTimers();
    }
  },
);
