import { createElement as h } from "react";
import { expect, it, vi } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import type { TextRasterLease } from "../graphics/textRaster.types";
import { DirectScene } from "./scene";
import { createDirectReconciler } from "./reconciler";

const metrics = {
  prepare() {},
  metrics() {
    return { lineHeight: 16, width: (s: string) => s.length * 8 };
  },
};
function setup() {
  const port = new RecordingSceneGraph();
  const finish: ((lease: TextRasterLease) => void)[] = [];
  const acquire = vi.fn(() => new Promise<TextRasterLease>((resolve) => finish.push(resolve)));
  const scene = new DirectScene(port, {
    viewport: { width: 200, height: 100 },
    text: metrics,
    textRaster: { acquire, dispose() {} },
  });
  return { port, scene, acquire, finish, root: createDirectReconciler(scene) };
}
function bitmap(uri: string) {
  return { image: { uri, width: 80, height: 20, inset: 2, offsetX: 1 }, release: vi.fn() };
}
const title = (text: string) =>
  h("poster", { layout: { textRaster: true, style: { fontSize: 14, letterSpacing: 1 } } }, text);

it("G5 issues the fallback in the commit and the late bitmap as one field write to that same node", async () => {
  const { port, root, acquire, finish, scene } = setup();
  root.render(title("Ready"));
  const ref = port.root.children[0];
  expect(ref.type).toBe("label");
  expect(ref.fields.text).toBe("Ready");
  expect(port.hostCommits).toBe(1);
  expect(acquire).toHaveBeenCalledTimes(1);
  await root.whenCommitted();
  port.operations.length = 0;
  const flush = vi.spyOn(scene, "flush");
  const solves = scene.layout.calculations;
  const lease = bitmap("tmp:/ready.png");
  finish[0](lease);
  await Promise.resolve();
  expect(port.operations).toEqual([
    {
      operation: "set",
      node: ref.id,
      field: "rnrBitmap",
      value: { uri: "tmp:/ready.png", x: -1, y: -2, width: 80, height: 20 },
    },
  ]);
  expect(port.hostCommits).toBe(2);
  expect(flush).not.toHaveBeenCalled();
  expect(scene.layout.calculations).toBe(solves);
  root.unmount();
  expect(lease.release).toHaveBeenCalledTimes(1);
});

it("retains an independent pending request across other commits and releases obsolete replies", async () => {
  const { port, root, acquire, finish } = setup();
  const render = (text: string, color: string) =>
    root.render(h("group", null, title(text), h("rectangle", { fields: { color } })));
  render("first", "0xffffffff");
  render("first", "0xff0000ff");
  expect(acquire).toHaveBeenCalledTimes(1);
  render("second", "0xff0000ff");
  expect(acquire).toHaveBeenCalledTimes(2);
  const first = bitmap("tmp:/first"),
    second = bitmap("tmp:/second");
  finish[1](second);
  await Promise.resolve();
  port.operations.length = 0;
  finish[0](first);
  await Promise.resolve();
  expect(first.release).toHaveBeenCalledTimes(1);
  expect(port.operations).toEqual([]);
  render("third", "0xff0000ff");
  expect(second.release).toHaveBeenCalledTimes(1);
  root.unmount();
  port.operations.length = 0;
  const late = bitmap("tmp:/late");
  finish[2](late);
  await Promise.resolve();
  expect(late.release).toHaveBeenCalledTimes(1);
  expect(port.operations).toEqual([]);
});

it("keeps a pending bitmap across presentation changes and supersedes it when its ink changes", async () => {
  const { root, finish, acquire, port } = setup();
  const render = (opacity: number, color: string) =>
    root.render(
      h(
        "poster",
        {
          fields: { opacity },
          layout: { textRaster: true, style: { fontSize: 14, letterSpacing: 1, color } },
        },
        "Ready",
      ),
    );
  render(1, "white");
  render(0.5, "white");
  expect(acquire).toHaveBeenCalledTimes(1);
  render(0.5, "red");
  expect(acquire).toHaveBeenCalledTimes(2);
  const stale = bitmap("tmp:/white");
  finish[0](stale);
  await Promise.resolve();
  expect(stale.release).toHaveBeenCalledTimes(1);
  expect(port.root.children[0].fields.rnrBitmap).toBeUndefined();
  root.unmount();
});

it("releases a late mask after its owner switches to unmasked paint", async () => {
  const port = new RecordingSceneGraph();
  let finish!: (image: TextRasterLease) => void;
  const scene = new DirectScene(port, {
    viewport: { width: 48, height: 48 },
    text: metrics,
    textRaster: {
      acquire: vi.fn(),
      acquirePixels: () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
      dispose() {},
    },
  });
  const root = createDirectReconciler(scene);
  const onMaskBitmap = vi.fn();
  const render = (composedMask: boolean) =>
    root.render(
      h("maskGroup", {
        layout: {
          style: { width: 40, height: 40 },
          radiusStyle: { borderRadius: 4 },
          composedMask,
          onMaskBitmap,
        },
      }),
    );
  render(true);
  render(false);
  const stale = bitmap("tmp:/mask");
  port.operations.length = 0;
  finish(stale);
  await Promise.resolve();
  expect(port.operations).toEqual([]);
  expect(onMaskBitmap).not.toHaveBeenCalled();
  expect(stale.release).toHaveBeenCalledTimes(1);
  root.unmount();
});

it("sizes a mixed bitmap by the fonts in every run and reuses those runs until their ink changes", async () => {
  const port = new RecordingSceneGraph();
  const acquireInline = vi.fn(async () => bitmap("tmp:/mixed"));
  const scene = new DirectScene(port, {
    viewport: { width: 300, height: 100 },
    text: {
      prepare() {},
      metrics(style) {
        const size = Number(style.fontSize);
        return { lineHeight: size, width: (s: string) => (s.length * size) / 2 };
      },
    },
    textRaster: { acquire: vi.fn(), acquireInline, dispose() {} },
  });
  const root = createDirectReconciler(scene);
  const render = (fontSize: number, color: string) =>
    root.render(
      h(
        "poster",
        {
          layout: {
            textRaster: true,
            inlineRaster: true,
            style: { alignSelf: "flex-start", fontSize: 10, letterSpacing: 1 },
          },
        },
        "A",
        h("label", { layout: { style: { fontSize, color }, scalarText: "BB" } }),
      ),
    );
  try {
    render(30, "red");
    expect(port.root.children[0].fields).toMatchObject({ text: "ABB", width: 37, height: 30 });
    expect(acquireInline).toHaveBeenCalledTimes(1);
    render(30, "red");
    expect(acquireInline).toHaveBeenCalledTimes(1);
    render(30, "green");
    expect(acquireInline).toHaveBeenCalledTimes(2);
    render(40, "green");
    expect(port.root.children[0].fields).toMatchObject({ width: 47, height: 40 });
    expect(acquireInline).toHaveBeenCalledTimes(3);
    await root.whenCommitted();
  } finally {
    root.unmount();
  }
});

it("releases a refused native bitmap write and keeps the foreground label usable", async () => {
  const { port, root, finish } = setup();
  const onRasterFailure = vi.fn();
  const onRasterSource = vi.fn();
  const write = port.set.bind(port);
  vi.spyOn(port, "set").mockImplementation((ref, key, value) => {
    if (key === "rnrBitmap") throw Error("Image address refused");
    write(ref, key, value);
  });
  try {
    root.render(
      h(
        "poster",
        { layout: { textRaster: true, style: { fontSize: 14 }, onRasterFailure, onRasterSource } },
        "Readable",
      ),
    );
    const image = bitmap("tmp:/refused");
    finish[0](image);
    await vi.waitFor(() => expect(onRasterFailure).toHaveBeenCalledOnce());
    expect(image.release).toHaveBeenCalledOnce();
    expect(onRasterSource).not.toHaveBeenCalled();
    expect(port.root.children[0].fields.text).toBe("Readable");
    expect(port.root.children[0].fields.rnrBitmap).toBeUndefined();
    await root.whenCommitted();
  } finally {
    root.unmount();
  }
});

it("updates nested mask coordinates when their containing branch is moved between owners", () => {
  const port = new RecordingSceneGraph();
  const scene = new DirectScene(port, { viewport: { width: 150, height: 90 }, text: metrics });
  const box = { width: 40, height: 30 };
  const outer = scene.create("maskGroup", { layout: { style: box } });
  const branch = scene.create("group", {
    layout: { style: { ...box, transform: [{ translateX: 20 }] } },
  });
  const mask = scene.create("maskGroup", {
    layout: { style: box, composedMask: true, radiusStyle: { borderRadius: 4 } },
  });
  scene.insert(scene.root, outer);
  scene.insert(outer, branch);
  scene.insert(branch, mask);
  scene.flush();
  const recorded = port.nodes.get(mask.ref!.id)!;
  expect(recorded.fields.maskOffset).toEqual([20, 0]);
  scene.insert(scene.root, branch);
  scene.flush();
  expect(recorded.fields.maskOffset).toEqual([0, 0]);
  scene.insert(outer, branch);
  scene.flush();
  expect(recorded.fields.maskOffset).toEqual([20, 0]);
  scene.remove(scene.root, outer);
  scene.flush();
  expect(port.nodes.size).toBe(1);
});

it.each(["resolved", "rejected"] as const)(
  "ignores a %s reply after its owner leaves during a failed layout",
  async (outcome) => {
    let accept!: (lease: TextRasterLease) => void;
    let refuse!: (cause: Error) => void;
    const acquire = vi.fn(
      () =>
        new Promise<TextRasterLease>((resolve, reject) => {
          accept = resolve;
          refuse = reject;
        }),
    );
    const port = new RecordingSceneGraph();
    const onError = vi.fn();
    let failMetrics = false;
    const root = createDirectReconciler(
      new DirectScene(port, {
        viewport: { width: 100, height: 60 },
        text: {
          prepare() {},
          metrics() {
            if (failMetrics) throw Error("failed layout");
            return metrics.metrics();
          },
        },
        textRaster: { acquire, dispose() {} },
        onError,
      }),
    );
    try {
      root.render(title("Pending"));
      const old = port.root.children[0];
      failMetrics = true;
      expect(() => root.render(h("label", null, "Replacement"))).toThrow("failed layout");
      expect(port.root.children[0]).toBe(old);
      const errors = onError.mock.calls.length;
      const stale = bitmap("tmp:/stale");
      if (outcome === "resolved") accept(stale);
      else refuse(Error("obsolete source"));
      await Promise.resolve();
      await Promise.resolve();
      expect(acquire).toHaveBeenCalledOnce();
      expect(old.fields.rnrBitmap).toBeUndefined();
      expect(stale.release).toHaveBeenCalledTimes(outcome === "resolved" ? 1 : 0);
      expect(onError).toHaveBeenCalledTimes(errors);
      failMetrics = false;
      root.render(h("label", null, "Recovered"));
      expect(port.root.children[0].fields.text).toBe("Recovered");
    } finally {
      root.unmount();
    }
    expect(port.nodes.size).toBe(1);
  },
);

it("keeps a known system fallback when the firmware rejects the packaged font in the issuing batch", async () => {
  const port = new RecordingSceneGraph();
  const set = port.set.bind(port);
  vi.spyOn(port, "set").mockImplementation((ref, key, value) => {
    if (ref.type === "label" && key === "font" && typeof value === "object" && value)
      throw Error("retired native font");
    set(ref, key, value);
  });
  let useSystem = false;
  const acquire = vi.fn(async () => bitmap("tmp:/unusable-face"));
  const root = createDirectReconciler(
    new DirectScene(port, {
      viewport: { width: 160, height: 70 },
      text: {
        ...metrics,
        fontAsset: () => "pkg:/face.ttf",
        nativeLabelFont: () => (useSystem ? "font:SmallSystemFont" : undefined),
        usesSystemFont: () => useSystem,
        recoverReadiness: () => (useSystem = true),
      },
      textRaster: { acquire, dispose() {} },
    }),
  );
  try {
    root.render(title("Readable"));
    await root.whenCommitted();
    const label = port.root.children.find((n) => n.type === "label")!;
    expect(label.fields).toMatchObject({ text: "Readable", font: "font:SmallSystemFont" });
    expect(label.fields.rnrBitmap).toBeUndefined();
    expect(acquire).not.toHaveBeenCalled();
  } finally {
    root.unmount();
  }
});
