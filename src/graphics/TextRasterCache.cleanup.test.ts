import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { createElement as h } from "react";
import { expect, it, vi } from "vitest";
import { createDirectReconciler } from "../direct/reconciler";
import { DirectScene } from "../direct/scene";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { roundedMask } from "./surfaces";
import { TextRasterCache } from "./TextRasterCache";

it("retires admission immediately and retries only a failed transport disposal", async () => {
  const failure = Error("Raster transport disposal failed");
  let failures = 1;
  const dispose = vi.fn(() => {
    if (failures-- > 0) throw failure;
  });
  const cache = new TextRasterCache(
    {
      mask: async () => new Uint8Array(),
      write: async (name) => "fixture:/" + name,
      delete: async () => {},
      dispose,
    },
    400,
  );
  const pixels = { key: "shape", width: 10, height: 10, pixels: new Uint8Array(400) };
  const lease = await cache.acquirePixels(pixels);
  expect(() => cache.dispose()).toThrow(failure);
  expect(cache.diagnostics()).toEqual({ entries: 0, bytes: 0, pending: 0, leased: 0 });
  await expect(cache.acquirePixels(pixels)).rejects.toThrow(/retired/);
  cache.dispose();
  cache.dispose();
  expect(dispose).toHaveBeenCalledTimes(2);
  lease.release();
  lease.release();
});

it("does not replay successful transport cleanup during reentrant disposal", () => {
  const dispose = vi.fn(() => cache.dispose());
  const cache = new TextRasterCache({
    mask: async () => new Uint8Array(),
    write: async (name) => "fixture:/" + name,
    delete: async () => {},
    dispose,
  });
  cache.dispose();
  cache.dispose();
  expect(dispose).toHaveBeenCalledTimes(1);
});

async function expectCollected(ref: WeakRef<object>) {
  setFlagsFromString("--expose_gc");
  const collect: () => void = runInNewContext("gc");
  for (let attempt = 0; attempt < 4; attempt++) {
    await new Promise<void>((resolve) => setImmediate(resolve));
    collect();
    if (!ref.deref()) return;
  }
  expect(ref.deref()).toBeUndefined();
}

function requestImage(cache: TextRasterCache) {
  const pixels = new Uint8Array(32 * 32 * 4);
  return {
    source: new WeakRef(pixels),
    granted: cache.acquirePixels({ key: "tile", width: 32, height: 32, pixels }),
  };
}

it.each([false, true])(
  "collects source pixels while the displayed image still has a lease (queued %s)",
  async (queued) => {
    const cache = new TextRasterCache(
      {
        mask: async () => new Uint8Array(),
        write: async () => "fixture:/tile.png",
        delete: async () => {},
        dispose() {},
      },
      undefined,
      undefined,
      queued,
    );
    try {
      const { source, granted } = requestImage(cache);
      const lease = await granted;
      await expectCollected(source);
      expect(cache.diagnostics().leased).toBe(1);
      expect(lease.image.uri).toBe("fixture:/tile.png");
      lease.release();
      lease.release();
      expect(cache.diagnostics().leased).toBe(0);
    } finally {
      cache.dispose();
    }
  },
);

function maskScene(Cache = TextRasterCache) {
  const write = vi.fn(async () => "fixture:/shared.png");
  const cache = new Cache(
    { mask: async () => new Uint8Array(), write, delete: async () => {}, dispose() {} },
    undefined,
    undefined,
    true,
  );
  const scene = new DirectScene(new RecordingSceneGraph(), {
    viewport: { width: 120, height: 100 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 16, width: () => 8 }) },
    textRaster: cache,
  });
  function dispose() {
    cache.dispose();
    scene.fonts.dispose();
    scene.layout.dispose();
  }
  return { cache, scene, write, dispose };
}

function replaceMaskCallback(scene: DirectScene, ready: () => void, onRasterFailure?: () => void) {
  const style = { width: 40, height: 40 };
  const layout = { style, composedMask: true, radiusStyle: { borderRadius: 4 } };
  const old = () => {
    throw Error("The previous mask callback was used");
  };
  const mask = scene.create("maskGroup", { layout: { ...layout, onMaskBitmap: old } });
  scene.insert(scene.root, mask);
  scene.flush();
  const slot = mask.bitmap;
  expect(slot?.started).toBe(true);
  scene.update(mask, {
    layout: {
      ...layout,
      radiusStyle: { ...layout.radiusStyle },
      onMaskBitmap: ready,
      onRasterFailure,
    },
  });
  scene.flush();
  expect(mask.bitmap).toBe(slot);
  return { callback: new WeakRef(old), style: new WeakRef(layout.radiusStyle) };
}

it("forgets the old callback and radius style while the same mask stays on screen", async () => {
  const ready = vi.fn();
  const { cache, scene, write, dispose } = maskScene();
  try {
    const previous = replaceMaskCallback(scene, ready);
    await expectCollected(previous.callback);
    await expectCollected(previous.style);
    expect(write).toHaveBeenCalledTimes(1);
    expect(ready).toHaveBeenCalledExactlyOnceWith(40, 40);
    expect(cache.diagnostics().leased).toBe(1);
    scene.remove(scene.root, scene.root.children[0]);
    scene.flush();
    expect(cache.diagnostics().leased).toBe(0);
  } finally {
    dispose();
  }
});

it("forgets the previous mask style after both writes fail on a mounted view", async () => {
  const { cache, scene, write, dispose } = maskScene();
  const ready = vi.fn();
  const failed = vi.fn();
  write.mockRejectedValue(Error("Mask write refused"));
  try {
    const previous = replaceMaskCallback(scene, ready, failed);
    await expectCollected(previous.callback);
    await expectCollected(previous.style);
    expect(write).toHaveBeenCalledTimes(2);
    expect(ready).not.toHaveBeenCalled();
    expect(failed).toHaveBeenCalledOnce();
    expect(cache.diagnostics()).toEqual({ entries: 0, pending: 0, leased: 0, bytes: 0 });
    scene.remove(scene.root, scene.root.children[0]);
    scene.flush();
  } finally {
    dispose();
  }
});

function removeFirstMask(scene: DirectScene) {
  const style = { width: 40, height: 40 };
  const layout = { style, composedMask: true, radiusStyle: { borderRadius: 4 } };
  const first = scene.create("maskGroup", { layout });
  const screen = scene.create("group", { layout: { style } });
  const second = scene.create("maskGroup", { layout });
  scene.insert(scene.root, first);
  scene.insert(scene.root, screen);
  scene.insert(screen, second);
  scene.flush();
  expect(first.bitmap?.started).toBe(true);
  expect(second.bitmap?.started).toBe(true);

  // Both requests have joined the same draw. Before the queue can issue it,
  // remove the original caller and cover the only remaining one.
  scene.update(screen, { layout: { style: { ...style, display: "none" } } });
  scene.remove(scene.root, first);
  scene.flush();
  expect(first.attached).toBe(false);
  expect(scene.underCover(second)).toBe(true);
  return new WeakRef(first);
}

it("collects the first mask while its shared image is still waiting for idle time", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const { cache, scene, write, dispose } = maskScene();
  try {
    await expectCollected(removeFirstMask(scene));
    expect(cache.diagnostics()).toMatchObject({ entries: 1, pending: 1 });
    expect(write).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(500);
    expect(write).toHaveBeenCalledTimes(1);
    expect(cache.diagnostics()).toMatchObject({ leased: 1, pending: 0 });
    scene.remove(scene.root, scene.root.children[0]);
    scene.flush();
    expect(cache.diagnostics().leased).toBe(0);
  } finally {
    dispose();
    vi.useRealTimers();
  }
});

function addSharedMask(scene: DirectScene, size = 40) {
  const style = { width: size, height: size };
  const layout = { style, composedMask: true, radiusStyle: { borderRadius: 4 } };
  const mask = scene.create("maskGroup", { layout });
  scene.insert(scene.root, mask);
  scene.flush();
  return new WeakRef(mask);
}

function blockedMaskScene(Cache = TextRasterCache) {
  const fixture = maskScene(Cache);
  let finish!: () => void;
  const busy = new Promise<void>((resolve) => {
    finish = resolve;
  });
  fixture.write.mockImplementationOnce(async () => {
    await busy;
    return "fixture:/shared.png";
  });
  return { ...fixture, finish };
}

it("collects a mask removed before the first visible write starts", async () => {
  // The SDK host cannot read module-local state from the frontend bundle.
  vi.resetModules();
  const { TextRasterCache: HostCache } = await import("./TextRasterCache");
  expect(HostCache).not.toBe(TextRasterCache);
  const { cache, scene, write, finish, dispose } = blockedMaskScene(HostCache);
  try {
    const first = addSharedMask(scene);
    const removed = addSharedMask(scene, 32);
    expect(cache.diagnostics()).toMatchObject({ entries: 2, pending: 2, leased: 2 });
    scene.remove(scene.root, scene.root.children[1]);
    scene.flush();
    expect(write).not.toHaveBeenCalled();
    await expectCollected(removed);
    expect(write).toHaveBeenCalledOnce();
    expect(cache.diagnostics()).toMatchObject({ entries: 1, pending: 1, leased: 1 });
    finish();
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(first.deref()?.applied.maskUri).toBe("fixture:/shared.png");
    expect(write).toHaveBeenCalledOnce();
    scene.remove(scene.root, scene.root.children[0]);
    scene.flush();
    expect(cache.diagnostics().leased).toBe(0);
  } finally {
    finish();
    dispose();
  }
});

it("collects active and queued mask views without waiting for another owner", async () => {
  const { cache, scene, write, finish, dispose } = blockedMaskScene();
  try {
    const active = addSharedMask(scene);
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(write).toHaveBeenCalledOnce();
    const queued = addSharedMask(scene, 32);
    expect(cache.diagnostics()).toMatchObject({ entries: 2, pending: 2, leased: 2 });
    scene.remove(scene.root, scene.root.children[1]);
    scene.remove(scene.root, scene.root.children[0]);
    scene.flush();
    await expectCollected(active);
    await expectCollected(queued);
    // Only the already issued draw can still use the transport.
    expect(cache.diagnostics()).toMatchObject({ entries: 1, pending: 1, leased: 0 });
    finish();
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(write).toHaveBeenCalledOnce();
    expect(cache.diagnostics()).toMatchObject({ entries: 1, pending: 0, leased: 0 });
  } finally {
    finish();
    dispose();
  }
});

it.each(["first", "last"])(
  "lets a removed view go while a caller without priority still needs its mask (view %s)",
  async (order) => {
    const { cache, scene, write, finish, dispose } = blockedMaskScene();
    const request = () => cache.acquirePixels(roundedMask({ borderRadius: 4 }, 40, 40));
    let pending: ReturnType<typeof request> | undefined;
    try {
      if (order === "last") pending = request();
      const removed = addSharedMask(scene);
      pending ??= request();
      await new Promise<void>((resolve) => setImmediate(resolve));
      expect(write).toHaveBeenCalledOnce();
      scene.remove(scene.root, scene.root.children[0]);
      scene.flush();
      await expectCollected(removed);
      expect(cache.diagnostics()).toMatchObject({ entries: 1, pending: 1, leased: 1 });
      finish();
      const lease = await pending;
      expect(lease.image.uri).toBe("fixture:/shared.png");
      lease.release();
      expect(cache.diagnostics().leased).toBe(0);
      expect(write).toHaveBeenCalledOnce();
    } finally {
      finish();
      dispose();
      await pending?.catch(() => {});
    }
  },
);

it("collects the original mask before its active write finishes for a replacement", async () => {
  const { cache, scene, write, finish, dispose } = blockedMaskScene();
  try {
    const first = addSharedMask(scene);
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(write).toHaveBeenCalledOnce();
    scene.remove(scene.root, scene.root.children[0]);
    const second = addSharedMask(scene);
    await expectCollected(first);
    expect(cache.diagnostics()).toMatchObject({ entries: 1, pending: 1, leased: 1 });
    finish();
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(second.deref()?.applied.maskUri).toBe("fixture:/shared.png");
    expect(write).toHaveBeenCalledOnce();
    scene.remove(scene.root, scene.root.children[0]);
    scene.flush();
    expect(cache.diagnostics().leased).toBe(0);
  } finally {
    finish();
    dispose();
  }
});

it.each([
  { inlineRaster: false, outcome: "published" },
  { inlineRaster: true, outcome: "published" },
  { inlineRaster: false, outcome: "held" },
  { inlineRaster: true, outcome: "held" },
  { inlineRaster: false, outcome: "failed" },
  { inlineRaster: true, outcome: "failed" },
])(
  "collects temporary metrics on a mounted poster ($outcome, inline $inlineRaster)",
  async ({ inlineRaster, outcome }) => {
    const port = new RecordingSceneGraph();
    const release = vi.fn();
    const onRasterFailure = vi.fn();
    const image = { uri: "fixture:/title.png", width: 40, height: 40, inset: 0 };
    const sources: WeakRef<object>[] = [];
    const draw = async (metrics: object) => {
      sources.push(new WeakRef(metrics));
      if (outcome === "failed") throw Error("Text drawing failed");
      return { image, release };
    };
    const scene = new DirectScene(port, {
      viewport: { width: 120, height: 100 },
      text: { prepare() {}, metrics: () => ({ lineHeight: 16, width: () => 8 }) },
      textRaster: {
        acquire: ({ metrics }) => draw(metrics),
        acquireInline: ({ runs }) => draw(runs[0].metrics),
        dispose() {},
      },
    });
    const root = createDirectReconciler(scene);
    const style = { width: 40, height: 40, fontSize: 14 };
    const layout = { style, textRaster: true, inlineRaster, onRasterFailure };
    const poster = h("poster", { layout }, "A");
    const render = (hidden: boolean) => {
      const viewport = { width: 120, height: 100 };
      const screen = hidden ? { ...viewport, display: "none" } : viewport;
      root.render(outcome === "held" ? h("group", { layout: { style: screen } }, poster) : poster);
    };
    try {
      render(false);
      expect(sources).toHaveLength(1);
      if (outcome === "held") render(true);
      await expectCollected(sources[0]);
      const first = port.root.children[0];
      const node = outcome === "held" ? first.children[0] : first;
      if (outcome === "held") {
        expect(node.fields.rnrBitmap).toBeUndefined();
        render(false);
      }
      if (outcome === "failed") {
        expect(sources).toHaveLength(2);
        expect(sources[1].deref()).toBeUndefined();
        expect(onRasterFailure).toHaveBeenCalledOnce();
      } else {
        expect(sources).toHaveLength(1);
        expect(node.fields.rnrBitmap).toMatchObject({ uri: image.uri });
        expect(onRasterFailure).not.toHaveBeenCalled();
      }
      expect(release).not.toHaveBeenCalled();
    } finally {
      root.unmount();
    }
    expect(release).toHaveBeenCalledTimes(outcome === "failed" ? 0 : 1);
  },
);

it.each([false, true])(
  "clears a failed visible text write before recycling the poster (previous image %s)",
  async (previous) => {
    const port = new RecordingSceneGraph();
    const write = port.set.bind(port);
    let refuse = false;
    vi.spyOn(port, "set").mockImplementation((ref, key, value) => {
      write(ref, key, value);
      if (key === "rnrBitmap" && refuse) throw Error("Text field failed after mutation");
    });
    const release = vi.fn();
    const failure = vi.fn();
    const scene = new DirectScene(port, {
      viewport: { width: 120, height: 100 },
      text: { prepare() {}, metrics: () => ({ lineHeight: 16, width: () => 8 }) },
      textRaster: {
        acquire: async ({ layout }) => ({
          image: { uri: `fixture:/${layout.text}.png`, width: 40, height: 40, inset: 0 },
          release: () => release(layout.text),
        }),
        dispose() {},
      },
    });
    const root = createDirectReconciler(scene);
    const render = (text: string) => {
      const style = { width: 40, height: 40 };
      const layout = { style, textRaster: true, onRasterFailure: () => failure(text) };
      root.render(h("poster", { layout }, text));
    };
    try {
      if (previous) {
        render("P");
        await Promise.resolve();
      }
      render("A");
      const poster = port.root.children[0];
      refuse = true;
      await Promise.resolve();
      refuse = false;
      expect(poster.fields.rnrBitmap).toMatchObject({ uri: "fixture:/A.png" });
      expect(failure).toHaveBeenCalledExactlyOnceWith("A");
      expect(release).toHaveBeenCalledWith("A");
      render("B");
      expect(port.root.children[0]).toBe(poster);
      expect(poster.fields.rnrBitmap).toBeNull();
      await Promise.resolve();
      expect(poster.fields.rnrBitmap).toMatchObject({ uri: "fixture:/B.png" });
      expect(failure).toHaveBeenCalledOnce();
    } finally {
      root.unmount();
    }
    expect(release.mock.calls).toEqual(previous ? [["P"], ["A"], ["B"]] : [["A"], ["B"]]);
  },
);

for (const kind of ["mask", "text"]) {
  it.each([
    { replace: false, partial: false },
    { replace: true, partial: false },
    { replace: false, partial: true },
    { replace: true, partial: true },
  ])(
    `reports a failed held ${kind} only to its slot (replace $replace, partial write $partial)`,
    async ({ replace, partial }) => {
      const port = new RecordingSceneGraph();
      const write = port.set.bind(port);
      const field = kind === "mask" ? "maskUri" : "rnrBitmap";
      let refused = false;
      vi.spyOn(port, "set").mockImplementation((ref, key, value) => {
        if (key === field && !refused) {
          refused = true;
          if (partial) write(ref, key, value);
          throw Error("Bitmap address refused");
        }
        write(ref, key, value);
      });
      const old = vi.fn();
      const fresh = vi.fn();
      const releases = [vi.fn(), vi.fn()];
      const viewport = { width: 120, height: 100 };
      let issued = 0;
      const acquire = async () => ({
        image: { uri: `fixture:/${issued}.png`, width: 40, height: 40, inset: 0 },
        release: releases[issued++],
      });
      const scene = new DirectScene(port, {
        viewport,
        text: { prepare() {}, metrics: () => ({ lineHeight: 16, width: () => 8 }) },
        textRaster: { acquire, acquirePixels: acquire, dispose() {} },
      });
      const root = createDirectReconciler(scene);
      const render = (hidden: boolean, next = false, enabled = true) => {
        const layout = { style: { width: 40, height: 40 }, onRasterFailure: next ? fresh : old };
        const radiusStyle = { borderRadius: next ? 8 : 4 };
        root.render(
          h(
            "group",
            { layout: { style: hidden ? { ...viewport, display: "none" } : viewport } },
            kind === "mask"
              ? h("maskGroup", { layout: { ...layout, composedMask: enabled, radiusStyle } })
              : h("poster", { layout: { ...layout, textRaster: enabled } }, next ? "B" : "A"),
          ),
        );
      };
      try {
        render(false);
        const node = port.root.children[0].children[0];
        render(true);
        await Promise.resolve();
        expect(refused).toBe(false);
        render(false);
        expect(refused).toBe(true);
        if (partial) expect(node.fields[field]).toBeTruthy();
        if (replace) {
          render(false, true);
          if (partial) expect(node.fields[field]).toBeNull();
        }
        await Promise.resolve();
        expect(old).toHaveBeenCalledTimes(replace ? 0 : 1);
        expect(fresh).not.toHaveBeenCalled();
        expect(releases[0]).toHaveBeenCalledOnce();
        expect(releases[1]).not.toHaveBeenCalled();
        if (replace) {
          expect(port.root.children[0].children[0]).toBe(node);
          if (kind === "mask") expect(node.fields.maskUri).toBe("fixture:/1.png");
          else expect(node.fields.rnrBitmap).toMatchObject({ uri: "fixture:/1.png" });
        } else if (partial) {
          render(false, false, false);
          expect(node.fields[field]).toBeNull();
        }
      } finally {
        root.unmount();
      }
      expect(releases[0]).toHaveBeenCalledOnce();
      expect(releases[1]).toHaveBeenCalledTimes(replace ? 1 : 0);
    },
  );
}

function nestedMaskPair(refuseField?: string) {
  const viewport = { width: 120, height: 100 };
  const port = new RecordingSceneGraph();
  const activations: { batch: number; uri: string }[] = [];
  const write = port.set.bind(port);
  vi.spyOn(port, "set").mockImplementation((ref, key, value) => {
    write(ref, key, value);
    if (key === refuseField) {
      refuseField = undefined;
      throw Error("Mask field failed after mutation");
    }
    if (key === "maskUri" && typeof value === "string" && value)
      activations.push({ batch: port.hostCommits, uri: value });
  });
  const reply = new Map<number, () => void>();
  const refuse = new Map<number, () => void>();
  const failure = vi.fn();
  const issued = vi.fn();
  const release = vi.fn();
  let requests = 0;
  const scene = new DirectScene(port, {
    viewport,
    text: { prepare() {}, metrics: () => ({ lineHeight: 16, width: () => 8 }) },
    textRaster: {
      acquire: vi.fn(),
      acquirePixels: ({ width, height }) =>
        new Promise((resolve, reject) => {
          requests++;
          refuse.set(width, () => reject(Error("Mask draw refused")));
          reply.set(width, () =>
            resolve({
              image: { uri: `fixture:/${width}.png`, width, height, inset: 0 },
              release: () => release(width),
            }),
          );
        }),
      resumeQueued() {},
      dispose() {},
    },
  });
  const root = createDirectReconciler(scene);
  const mask = (width: number, disabled?: number) => ({
    layout: {
      composedMask: disabled !== width,
      onMaskBitmap: issued,
      onRasterFailure: () => failure(width),
      style: { width, height: width },
      radiusStyle: { borderRadius: 4 },
    },
  });
  const pair = (disabled?: number, inner = 40) =>
    h("maskGroup", mask(80, disabled), h("group", null, h("maskGroup", mask(inner, disabled))));
  let content = pair();
  const render = (hidden: boolean, insert = false) => {
    const style = hidden ? { ...viewport, display: "none" } : viewport;
    const extra = insert ? h("group", { layout: { style: { width: 4, height: 4 } } }) : null;
    root.render(h("group", { layout: { style } }, content, extra));
  };
  return {
    root,
    port,
    render,
    activations,
    reply,
    refuse,
    failure,
    issued,
    release,
    get requests() {
      return requests;
    },
    disable(width: number) {
      content = pair(width);
    },
    resizeChild(width: number) {
      content = pair(undefined, width);
    },
  };
}

async function finishResizedPair(f: ReturnType<typeof nestedMaskPair>) {
  expect(f.activations).toEqual([]);
  expect(f.failure).not.toHaveBeenCalled();
  expect(f.release).toHaveBeenCalledExactlyOnceWith(40);
  expect(f.requests).toBe(3);
  f.reply.get(32)!();
  await Promise.resolve();
  expect(f.activations.map(({ uri }) => uri)).toEqual(["fixture:/32.png", "fixture:/80.png"]);
  expect(f.activations[0].batch).toBe(f.activations[1].batch);
}

it.each([false, true])(
  "stops the old batch when a mask callback replaces its own lease (throws %s)",
  async (throws) => {
    const f = nestedMaskPair();
    f.issued.mockImplementationOnce(() => {
      f.resizeChild(32);
      f.render(false);
      if (throws) throw Error("Old mask callback failed");
    });
    try {
      f.render(false);
      f.reply.get(40)!();
      f.reply.get(80)!();
      await Promise.resolve();
      expect(f.issued).toHaveBeenCalledExactlyOnceWith(40, 40);
      await finishResizedPair(f);
    } finally {
      f.root.unmount();
    }
    expect(f.release).toHaveBeenCalledTimes(3);
    expect(f.release).toHaveBeenCalledWith(32);
    expect(f.release).toHaveBeenCalledWith(80);
  },
);

it("finishes the outer mask on reveal when the inner callback hides the screen", async () => {
  const f = nestedMaskPair();
  f.issued.mockImplementationOnce(() => f.render(true));
  try {
    f.render(false);
    f.reply.get(40)!();
    f.reply.get(80)!();
    await Promise.resolve();
    expect(f.port.root.children[0].fields.visible).toBe(false);
    expect(f.issued).toHaveBeenCalledExactlyOnceWith(40, 40);
    expect(f.activations.map(({ uri }) => uri)).toEqual(["fixture:/40.png"]);
    f.render(false);
    await Promise.resolve();
    expect(f.activations.map(({ uri }) => uri)).toEqual(["fixture:/40.png", "fixture:/80.png"]);
    expect(f.issued).toHaveBeenCalledTimes(2);
    expect(f.issued).toHaveBeenLastCalledWith(80, 80);
    expect(f.requests).toBe(2);
    expect(f.failure).not.toHaveBeenCalled();
    expect(f.release).not.toHaveBeenCalled();
  } finally {
    f.root.unmount();
  }
  expect(f.release).toHaveBeenCalledTimes(2);
});

it.each(["maskSize", "maskOffset", "maskUri"])(
  "clears partial mask state when %s fails after mutation",
  async (field) => {
    const f = nestedMaskPair(field);
    try {
      f.render(false);
      const outer = f.port.root.children[0].children[0];
      const inner = outer.children[0].children[0];
      f.reply.get(40)!();
      f.reply.get(80)!();
      await Promise.resolve();
      expect(inner.fields[field]).toBeTruthy();
      expect(f.failure).toHaveBeenCalledExactlyOnceWith(40);
      expect(f.release).toHaveBeenCalledExactlyOnceWith(40);
      f.disable(40);
      f.render(false);
      expect(inner.fields.maskSize).toBeNull();
      expect(inner.fields.maskOffset).toBe(field === "maskSize" ? undefined : null);
      expect(inner.fields.maskUri).toBe(field === "maskUri" ? null : undefined);
      expect(outer.fields.maskUri).toBe("fixture:/80.png");
      expect(f.requests).toBe(2);
    } finally {
      f.root.unmount();
    }
    expect(f.release).toHaveBeenCalledTimes(2);
    expect(f.release).toHaveBeenCalledWith(80);
  },
);

it.each([40, 80])(
  "waits for a resized child before publishing the held pair (%s px ready first)",
  async (first) => {
    const f = nestedMaskPair();
    try {
      f.render(false);
      f.reply.get(first)!();
      await Promise.resolve();
      f.render(true);
      f.reply.get(first === 40 ? 80 : 40)!();
      await Promise.resolve();
      f.resizeChild(32);
      f.render(false);
      await Promise.resolve();
      await finishResizedPair(f);
    } finally {
      f.root.unmount();
    }
    expect(f.release).toHaveBeenCalledTimes(3);
    expect(f.release).toHaveBeenCalledWith(32);
    expect(f.release).toHaveBeenCalledWith(80);
  },
);

it.each([
  { pending: 80, timing: "visible" },
  { pending: 80, timing: "reveal" },
  { pending: 80, timing: "idle layout" },
  { pending: 40, timing: "idle layout" },
])(
  "publishes the ready mask when the pending $pending px clip is disabled during $timing",
  async ({ pending, timing }) => {
    const f = nestedMaskPair();
    const ready = pending === 80 ? 40 : 80;
    const idle = timing === "idle layout";
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      f.render(false);
      f.reply.get(ready)!();
      await Promise.resolve();
      expect(f.activations).toEqual([]);
      if (idle) f.render(true);
      f.disable(pending);
      if (timing !== "visible") {
        f.render(true, idle);
        if (idle) {
          await vi.advanceTimersByTimeAsync(64);
          expect(f.port.root.children[0].children).toHaveLength(2);
          expect(vi.getTimerCount()).toBe(0);
        }
        await Promise.resolve();
        expect(f.activations).toEqual([]);
      }
      f.render(false, idle);
      await Promise.resolve();
      expect(f.activations.map(({ uri }) => uri)).toEqual([`fixture:/${ready}.png`]);
      f.reply.get(pending)!();
      await Promise.resolve();
      expect(f.requests).toBe(2);
      expect(f.failure).not.toHaveBeenCalled();
      expect(f.activations).toHaveLength(1);
      expect(f.release).toHaveBeenCalledExactlyOnceWith(pending);
    } finally {
      try {
        f.root.unmount();
      } finally {
        vi.useRealTimers();
      }
    }
    expect(f.release).toHaveBeenCalledTimes(2);
    expect(f.release).toHaveBeenCalledWith(ready);
  },
);

it.each([
  { first: 80, timing: "reveal" },
  { first: 40, timing: "reveal" },
  { first: 80, timing: "cover again" },
  { first: 40, timing: "idle layout" },
  { first: 80, timing: "idle layout" },
  { first: 40, timing: "outer failure" },
  { first: 80, timing: "inner failure" },
])(
  "activates ready nested masks when a cover splits their replies ($first px first, $timing)",
  async ({ first, timing }) => {
    const f = nestedMaskPair();
    const { root, port, render, activations, reply, refuse, failure, release } = f;
    const fails = timing.endsWith("failure");
    const second = first === 80 ? 40 : 80;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      render(false);
      expect(reply.size).toBe(2);
      reply.get(first)!();
      await Promise.resolve();
      expect(activations).toEqual([]);
      render(true);
      if (fails) {
        refuse.get(second)!();
        await Promise.resolve();
        expect(failure).not.toHaveBeenCalled();
        refuse.get(second)!();
        await Promise.resolve();
        expect(failure).toHaveBeenCalledExactlyOnceWith(second);
        // The fallback disables the failed clip without remounting its children.
        f.disable(second);
        render(true);
      } else reply.get(second)!();
      await Promise.resolve();
      expect(activations).toEqual([]);
      if (timing === "idle layout") {
        render(true, true);
        await vi.advanceTimersByTimeAsync(64);
        expect(port.root.children[0].children).toHaveLength(2);
        expect(vi.getTimerCount()).toBe(0);
      }
      if (timing === "cover again") {
        render(false);
        render(true);
        await Promise.resolve();
        expect(activations).toEqual([]);
      }
      render(false, timing === "idle layout");
      await Promise.resolve();
      expect(f.requests).toBe(fails ? 3 : 2);
      const addresses = activations.map(({ uri }) => uri);
      if (fails) expect(addresses).toEqual([`fixture:/${first}.png`]);
      else {
        expect(addresses).toEqual(["fixture:/40.png", "fixture:/80.png"]);
        expect(activations[0].batch).toBe(activations[1].batch);
      }
      expect(release).not.toHaveBeenCalled();
    } finally {
      try {
        root.unmount();
      } finally {
        vi.useRealTimers();
      }
    }
    expect(release).toHaveBeenCalledTimes(fails ? 1 : 2);
    expect(release).toHaveBeenCalledWith(first);
    if (!fails) expect(release).toHaveBeenCalledWith(second);
  },
);
