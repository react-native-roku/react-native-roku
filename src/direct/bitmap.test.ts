import { createElement as h } from "react";
import { expect, it, vi } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import type { TextRasterLease } from "../graphics/textRaster.types";
import { TextRasterCache } from "../graphics/TextRasterCache";
import { joinRasterBatch } from "../graphics/acquireRaster";
import { roundedMask } from "../graphics/surfaces";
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

function nestedMasks(native = true) {
  const onError = vi.fn();
  const transport = {
    mask: vi.fn(),
    write: vi.fn(async (name: string) => "tmp:/" + name),
    delete: vi.fn(async () => {}),
    dispose() {},
  };
  if (native) Object.assign(transport, { [joinRasterBatch]: true });
  const cache = new TextRasterCache(transport, undefined, undefined, true);
  const port = new RecordingSceneGraph();
  const scene = new DirectScene(port, {
    viewport: { width: 100, height: 100 },
    text: metrics,
    textRaster: cache,
    onError,
  });
  const root = createDirectReconciler(scene);
  const issued = vi.fn();
  const radiusStyle = { borderRadius: 4 };
  const failed = vi.fn();
  const mask = (width: number, enabled = true) => ({
    layout: {
      style: { width, height: width },
      radiusStyle,
      composedMask: enabled,
      onRasterFailure: () => failed(width),
      onMaskBitmap: issued,
    },
  });
  const warm = async (width: number) => {
    const lease = await cache.acquirePixels({
      ...roundedMask(radiusStyle, width, width),
      kind: "mask",
    });
    lease.release();
  };
  const render = (inner = true) =>
    root.render(h("maskGroup", mask(80), h("group", null, h("maskGroup", mask(40, inner)))));
  return { cache, port, root, issued, failed, warm, render, onError, write: transport.write };
}

it.each(["ready", "missing inner", "missing outer", "retired", "external"] as const)(
  "keeps nested mask writes together and joins the initial batch on a complete SDK cache hit (%s)",
  async (mode) => {
    const { cache, port, root, issued, warm, render, write } = nestedMasks(mode !== "external");
    try {
      if (mode !== "missing outer") await warm(80);
      if (mode !== "missing inner") await warm(40);
      render();
      const outer = port.root.children[0],
        inner = outer.children[0].children[0];
      const ready = mode === "ready" || mode === "retired";
      expect(port.hostCommits).toBe(1);
      expect(Boolean(inner.fields.maskUri)).toBe(ready);
      expect(Boolean(outer.fields.maskUri)).toBe(ready);
      expect(issued).not.toHaveBeenCalled();
      if (mode === "retired") root.render(null);
      await root.whenCommitted();
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (mode === "retired") expect(issued).not.toHaveBeenCalled();
      else {
        expect(port.hostCommits).toBe(ready ? 1 : 2);
        expect(inner.fields.maskUri).toBeTruthy();
        expect(outer.fields.maskUri).toBeTruthy();
        expect(issued.mock.calls).toEqual([
          [40, 40],
          [80, 80],
        ]);
      }
      expect(write).toHaveBeenCalledTimes(2);
    } finally {
      root.unmount();
      cache.dispose();
    }
  },
);

it("delivers the outer mask notification even when the inner callback throws", async () => {
  const { cache, root, issued, warm, render, onError } = nestedMasks();
  try {
    await warm(80);
    await warm(40);
    issued.mockImplementationOnce(() => {
      throw new Error("Mask listener failed");
    });
    render();
    await root.whenCommitted();
    expect(onError).toHaveBeenCalledExactlyOnceWith(
      new Error("Mask listener failed"),
      "recoverable",
    );
    expect(issued).toHaveBeenLastCalledWith(80, 80);
  } finally {
    root.unmount();
    cache.dispose();
  }
});

it.each(["maskSize", "maskOffset", "maskUri"])(
  "clears a cached inner mask after a partial %s write without retiring its parent",
  async (field) => {
    const { cache, port, root, issued, failed, warm, render } = nestedMasks();
    const set = port.set.bind(port);
    let refuse = true;
    vi.spyOn(port, "set").mockImplementation((ref, key, value) => {
      set(ref, key, value);
      if (refuse && key === field) {
        refuse = false;
        throw Error("Write failed after mutation");
      }
    });
    try {
      await warm(80);
      await warm(40);
      render();
      const outer = port.root.children[0],
        inner = outer.children[0].children[0];
      const uri = outer.fields.maskUri;
      expect(uri).toBeTruthy();
      expect(inner.fields[field]).toBeTruthy();
      expect(failed).not.toHaveBeenCalled();
      await root.whenCommitted();
      expect(failed).toHaveBeenCalledExactlyOnceWith(40);
      expect(issued).toHaveBeenCalledExactlyOnceWith(80, 80);
      render(false);
      expect(inner.fields[field]).toBeNull();
      expect(outer.fields.maskUri).toBe(uri);
    } finally {
      root.unmount();
      expect(cache.diagnostics().leased).toBe(0);
      cache.dispose();
    }
  },
);

it.each(["native", "external", "retired"] as const)(
  "issues a cached standalone mask in the original batch only for the SDK (%s)",
  async (mode) => {
    const write = vi.fn(async () => "tmp:/mask.png");
    const transport = { mask: vi.fn(), write, delete: vi.fn(async () => {}), dispose() {} };
    if (mode !== "external") Object.assign(transport, { [joinRasterBatch]: true });
    const cache = new TextRasterCache(transport, undefined, undefined, true);
    const port = new RecordingSceneGraph();
    const scene = new DirectScene(port, {
      viewport: { width: 48, height: 48 },
      text: metrics,
      textRaster: cache,
    });
    const root = createDirectReconciler(scene);
    const onMaskBitmap = vi.fn();
    const radiusStyle = { borderRadius: 4 };
    const request = { ...roundedMask(radiusStyle, 40, 40), kind: "mask" as const };
    try {
      const first = await cache.acquirePixels(request);
      first.release();
      root.render(
        h("maskGroup", {
          layout: {
            style: { width: 40, height: 40 },
            radiusStyle,
            composedMask: true,
            onMaskBitmap,
          },
        }),
      );
      const mask = port.root.children[0];
      expect(mask.fields.maskUri).toBe(mode === "external" ? undefined : "tmp:/mask.png");
      expect(port.hostCommits).toBe(1);
      expect(onMaskBitmap).not.toHaveBeenCalled();
      if (mode === "retired") root.render(null);
      await root.whenCommitted();
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (mode === "retired") expect(onMaskBitmap).not.toHaveBeenCalled();
      else {
        expect(mask.fields.maskUri).toBe("tmp:/mask.png");
        expect(onMaskBitmap).toHaveBeenCalledExactlyOnceWith(40, 40);
        expect(port.hostCommits).toBe(mode === "external" ? 2 : 1);
      }
      expect(write).toHaveBeenCalledTimes(1);
    } finally {
      root.unmount();
      expect(cache.diagnostics().leased).toBe(0);
      cache.dispose();
    }
  },
);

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

it("retries the committed mask shape even if the original style changes before the retry", async () => {
  const port = new RecordingSceneGraph();
  const keys: string[] = [];
  const radiusStyle = { borderRadius: 5 };
  const scene = new DirectScene(port, {
    viewport: { width: 48, height: 48 },
    text: metrics,
    textRaster: {
      acquire: vi.fn(),
      async acquirePixels({ key, width, height }) {
        keys.push(key);
        if (keys.length === 1) throw Error("Retry the original mask");
        return { image: { uri: "tmp:/" + key, width, height, inset: 0 }, release() {} };
      },
      dispose() {},
    },
  });
  const root = createDirectReconciler(scene);
  const render = () =>
    root.render(
      h("maskGroup", {
        layout: {
          style: { width: 40, height: 40 },
          radiusStyle,
          composedMask: true,
        },
      }),
    );
  try {
    render();
    radiusStyle.borderRadius = 12;
    await vi.waitFor(() => expect(keys).toHaveLength(2));
    expect(keys[1]).toBe(keys[0]);
    render();
    await vi.waitFor(() => expect(keys).toHaveLength(3));
    expect(keys[2]).toBe(roundedMask(radiusStyle, 40, 40).key);
    expect(keys[2]).not.toBe(keys[0]);
  } finally {
    root.unmount();
  }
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

it("publishes a cached title during the returning commit and keeps one live lease", async () => {
  const { TextRasterCache } = await import("../graphics/TextRasterCache");
  const draw = vi.fn(async (_runs: unknown, name: string) => "tmp:/" + name);
  const cache = new TextRasterCache(
    {
      draw,
      mask: async () => new Uint8Array(),
      write: async () => "",
      delete: async () => {},
      dispose() {},
    },
    8192 * 1024,
    undefined,
    true,
  );
  const port = new RecordingSceneGraph();
  const scene = new DirectScene(port, {
    viewport: { width: 200, height: 100 },
    text: metrics,
    textRaster: cache,
  });
  const root = createDirectReconciler(scene);
  try {
    root.render(title("First"));
    const label = port.root.children[0];
    expect(label.fields.rnrBitmap).toBeUndefined();
    await new Promise<void>((resolve) => setImmediate(resolve));
    const first = label.fields.rnrBitmap;
    expect(first).toMatchObject({ uri: "tmp:/text-1.png" });
    root.render(title("Next"));
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(label.fields.rnrBitmap).toMatchObject({ uri: "tmp:/text-2.png" });
    port.operations.length = 0;
    const onRasterSource = vi.fn();
    const returning = h(
      "poster",
      { layout: { textRaster: true, style: { fontSize: 14, letterSpacing: 1 }, onRasterSource } },
      "First",
    );
    const commits = port.hostCommits;
    root.render(returning);
    expect(port.hostCommits).toBe(commits + 1);
    expect(onRasterSource).not.toHaveBeenCalled();
    expect(label.fields.rnrBitmap).toEqual(first);
    const issued = port.operations.length;
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(onRasterSource).toHaveBeenCalledExactlyOnceWith("tmp:/text-1.png");
    expect(port.operations).toHaveLength(issued);
    expect(draw).toHaveBeenCalledTimes(2);
    expect(cache.diagnostics()).toMatchObject({ pending: 0, leased: 1 });
    root.render(title("Next"));
    root.render(returning);
    root.unmount();
    expect(cache.diagnostics().leased).toBe(0);
    await Promise.resolve();
    expect(onRasterSource).toHaveBeenCalledTimes(1);
  } finally {
    cache.dispose();
  }
});
