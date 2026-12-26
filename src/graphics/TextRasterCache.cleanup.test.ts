import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";
import { DirectScene } from "../direct/scene";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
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

function maskScene() {
  const write = vi.fn(async () => "fixture:/shared.png");
  const cache = new TextRasterCache(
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

function replaceMaskCallback(scene: DirectScene, ready: () => void) {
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
  scene.update(mask, { layout: { ...layout, onMaskBitmap: ready } });
  scene.flush();
  expect(mask.bitmap).toBe(slot);
  return new WeakRef(old);
}

it("forgets an old readiness callback while the same mask stays on screen", async () => {
  const ready = vi.fn();
  const { cache, scene, write, dispose } = maskScene();
  try {
    await expectCollected(replaceMaskCallback(scene, ready));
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
