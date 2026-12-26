import { expect, it, vi } from "vitest";
import { TextRasterCache, type TextRasterTransport } from "./TextRasterCache";
import type { TextRasterLease } from "./textRaster.types";

function fixture(maximumBytes = 400, prioritizeVisible = false) {
  let disposed = false;
  const transport: TextRasterTransport = {
    mask: vi.fn(async (spec) => new Uint8Array(spec.width * spec.height)),
    write: vi.fn(async (name) => {
      if (disposed) throw Error("Raster file port already retired");
      return "fixture:/" + name;
    }),
    delete: vi.fn(async () => {}),
    dispose: vi.fn(() => {
      disposed = true;
    }),
  };
  const cache = new TextRasterCache(transport, maximumBytes, undefined, prioritizeVisible);
  const pixels = { key: "same", width: 10, height: 10, pixels: () => new Uint8Array(400) };
  return { cache, transport, pixels };
}

it.each([NaN, Infinity, -Infinity])("rejects a byte budget of %s", async (limit) => {
  const { cache, pixels, transport } = fixture(limit, true);
  const draw = vi.fn(pixels.pixels);
  try {
    await expect(cache.acquirePixels({ ...pixels, pixels: draw })).rejects.toMatchObject({
      code: "C04_RASTER_BUDGET",
    });
    expect(draw).not.toHaveBeenCalled();
    expect(transport.write).not.toHaveBeenCalled();
    expect(cache.diagnostics()).toEqual({ entries: 0, bytes: 0, pending: 0, leased: 0 });
  } finally {
    cache.dispose();
  }
});

it("keeps drawing after a queued mask's priority check throws", async () => {
  const { cache, pixels, transport } = fixture(800, true);
  const failure = Error("Cannot check visibility");
  try {
    const next = cache.acquirePixels({ ...pixels, key: "next" });
    const failed = cache.acquirePixels({
      ...pixels,
      kind: "mask",
      priority() {
        throw failure;
      },
    });
    await expect(failed).rejects.toBe(failure);
    const lease = await next;
    expect(transport.write).toHaveBeenCalledTimes(1);
    expect(cache.diagnostics()).toEqual({ entries: 1, bytes: 400, pending: 0, leased: 1 });
    const retry = await cache.acquirePixels(pixels);
    expect(transport.write).toHaveBeenCalledTimes(2);
    retry.release();
    lease.release();
  } finally {
    cache.dispose();
  }
});

it("does not enqueue a draw when reading its kind closes the queue", async () => {
  const { cache, transport, pixels } = fixture(400, true);
  const result = cache.acquirePixels({
    ...pixels,
    get kind() {
      cache.dispose();
      return "mask" as const;
    },
  });
  await expect(result).rejects.toThrow("C04_RASTER_DISPOSED");
  expect(transport.write).not.toHaveBeenCalled();
  expect(cache.diagnostics()).toEqual({ entries: 0, bytes: 0, pending: 0, leased: 0 });
});

it("shares one reservation across pixel callers with and without a mask hint", async () => {
  const { cache, pixels, transport } = fixture(400, true);
  const next = { ...pixels, key: "next" };
  try {
    const covered = cache.acquirePixels({ ...pixels, kind: "mask", priority: () => "covered" });
    const [clip, graphic] = await Promise.all([covered, cache.acquirePixels(pixels)]);
    expect(clip.image).toBe(graphic.image);
    expect(transport.write).toHaveBeenCalledTimes(1);
    clip.release();
    await expect(cache.acquirePixels(next)).rejects.toThrow("C04_RASTER_BUDGET");
    expect(transport.delete).not.toHaveBeenCalled();
    graphic.release();
    const replacement = await cache.acquirePixels(next);
    expect(transport.delete).toHaveBeenCalledExactlyOnceWith(clip.image.uri);
    replacement.release();
    expect(cache.diagnostics()).toEqual({ entries: 1, bytes: 400, pending: 0, leased: 0 });
  } finally {
    cache.dispose();
  }
});

it.each(["visible", "obsolete"] as const)(
  "stops scanning when a priority check disposes the cache and returns %s",
  async (priority) => {
    const { cache, pixels, transport } = fixture(800, true);
    const first = cache.acquirePixels({ ...pixels, key: "first" });
    const mask = cache.acquirePixels({
      ...pixels,
      kind: "mask",
      priority() {
        cache.dispose();
        return priority;
      },
    });
    await Promise.all([
      expect(first).rejects.toThrow("C04_RASTER_DISPOSED"),
      expect(mask).rejects.toThrow("C04_RASTER_DISPOSED"),
    ]);
    expect(transport.write).not.toHaveBeenCalled();
    expect(cache.diagnostics()).toEqual({ entries: 0, bytes: 0, pending: 0, leased: 0 });
  },
);

it("shares a queued bitmap with a caller that joins inside the last priority check", async () => {
  const { cache, pixels, transport } = fixture(400, true);
  let nested: Promise<TextRasterLease> | undefined;
  try {
    const outer = await cache.acquirePixels({
      ...pixels,
      priority() {
        nested = cache.acquirePixels(pixels);
        return "obsolete";
      },
    });
    const inner = await nested!;
    expect(inner.image).toBe(outer.image);
    expect(transport.write).toHaveBeenCalledTimes(1);
    outer.release();
    inner.release();
    expect(cache.diagnostics()).toEqual({ entries: 1, bytes: 400, pending: 0, leased: 0 });
  } finally {
    cache.dispose();
  }
});

it.each(["obsolete", "throws"])(
  "keeps a new visible owner when the last priority check changes the shared mask (%s)",
  async (outcome) => {
    const { cache, pixels, transport } = fixture(400, true);
    const mask = { ...pixels, kind: "mask" as const };
    const failure = Error("Old view failed");
    let incoming: Promise<TextRasterLease> | undefined;
    try {
      const old = cache.acquirePixels({
        ...mask,
        priority() {
          incoming = cache.acquirePixels({ ...mask, priority: () => "visible" });
          if (outcome === "throws") throw failure;
          return "obsolete";
        },
      });
      if (outcome === "throws") await expect(old).rejects.toBe(failure);
      else await expect(old).rejects.toThrow("C04_RASTER_OBSOLETE");
      const lease = await incoming!;
      expect(transport.write).toHaveBeenCalledTimes(1);
      const next = { ...pixels, key: "next" };
      await expect(cache.acquirePixels(next)).rejects.toThrow("C04_RASTER_BUDGET");
      lease.release();
      (await cache.acquirePixels(next)).release();
      expect(transport.delete).toHaveBeenCalledExactlyOnceWith(lease.image.uri);
      expect(cache.diagnostics()).toEqual({ entries: 1, bytes: 400, pending: 0, leased: 0 });
    } finally {
      cache.dispose();
    }
  },
);

it("checks owners again if the timer for a covered mask cannot start", async () => {
  const { cache, pixels, transport } = fixture(400, true);
  const schedule = vi.spyOn(globalThis, "setTimeout").mockImplementationOnce(() => {
    throw Error("Cannot schedule the covered delay");
  });
  let checks = 0;
  try {
    const lease = await cache.acquirePixels({
      ...pixels,
      kind: "mask",
      priority: () => {
        checks++;
        return "covered";
      },
    });
    expect(checks).toBe(2);
    expect(transport.write).toHaveBeenCalledTimes(1);
    lease.release();
  } finally {
    schedule.mockRestore();
    cache.dispose();
  }
});

it("ignores a late covered timer after a visible draw restarts the delay", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const { cache, pixels, transport } = fixture(800, true);
  const clear = vi.spyOn(globalThis, "clearTimeout").mockImplementationOnce(() => {
    throw Error("Cannot cancel the covered delay");
  });
  try {
    const hidden = cache.acquirePixels({ ...pixels, kind: "mask", priority: () => "covered" });
    await vi.advanceTimersByTimeAsync(499);
    (await cache.acquirePixels({ ...pixels, key: "visible" })).release();
    expect(clear).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(499);
    expect(transport.write).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    (await hidden).release();
    expect(transport.write).toHaveBeenCalledTimes(2);
  } finally {
    clear.mockRestore();
    cache.dispose();
    vi.useRealTimers();
  }
});

it("settles covered owners even if cancelling the delay reenters disposal and fails", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const { cache, pixels, transport } = fixture(400, true);
  const clear = vi.spyOn(globalThis, "clearTimeout").mockImplementationOnce(() => {
    cache.dispose();
    throw Error("Cannot cancel the covered delay");
  });
  try {
    const hidden = cache.acquirePixels({ ...pixels, kind: "mask", priority: () => "covered" });
    const retired = expect(hidden).rejects.toThrow("C04_RASTER_DISPOSED");
    await vi.advanceTimersByTimeAsync(1);
    cache.dispose();
    await retired;
    await vi.advanceTimersByTimeAsync(500);
    expect(clear).toHaveBeenCalledTimes(1);
    expect(transport.dispose).toHaveBeenCalledTimes(1);
    expect(transport.write).not.toHaveBeenCalled();
    expect(cache.diagnostics()).toEqual({ entries: 0, bytes: 0, pending: 0, leased: 0 });
  } finally {
    clear.mockRestore();
    cache.dispose();
    vi.useRealTimers();
  }
});

it("drops removed cards while a covered card still waits for the same mask", async () => {
  vi.useFakeTimers();
  const { cache, pixels, transport } = fixture(400, true);
  const mask = { ...pixels, kind: "mask" as const };
  let current = 0;
  const card = (index: number) =>
    cache.acquirePixels({
      ...mask,
      priority: () => (current === index ? "covered" : "obsolete"),
    });
  try {
    let previous = card(0);
    await vi.advanceTimersByTimeAsync(0);
    while (current < 40) {
      const removed = expect(previous).rejects.toThrow("C04_RASTER_OBSOLETE");
      previous = card(++current);
      await vi.advanceTimersByTimeAsync(1);
      await removed;
    }
    expect(transport.write).not.toHaveBeenCalled();
    expect(cache.diagnostics()).toEqual({ entries: 1, bytes: 400, pending: 1, leased: 1 });

    const shown = cache.acquirePixels({ ...mask, priority: () => "visible" });
    const [covered, visible] = await Promise.all([previous, shown]);
    expect(covered.image).toBe(visible.image);
    expect(transport.write).toHaveBeenCalledTimes(1);
    covered.release();
    visible.release();
    expect(cache.diagnostics().leased).toBe(0);
  } finally {
    cache.dispose();
    vi.useRealTimers();
  }
});

it("protects a covered owner when a shared mask is checked for space", async () => {
  const { cache, pixels, transport } = fixture(400, true);
  try {
    const removed = cache.acquirePixels({ ...pixels, kind: "mask", priority: () => "obsolete" });
    const stale = expect(removed).rejects.toThrow("C04_RASTER_OBSOLETE");
    const retained = cache.acquirePixels({ ...pixels, kind: "mask", priority: () => "covered" });
    await expect(cache.acquirePixels({ ...pixels, key: "other" })).rejects.toThrow(
      "C04_RASTER_BUDGET",
    );
    await stale;
    expect(transport.write).not.toHaveBeenCalled();
    const [covered, shown] = await Promise.all([retained, cache.acquirePixels(pixels)]);
    expect(covered.image).toBe(shown.image);
    expect(transport.write).toHaveBeenCalledTimes(1);
    covered.release();
    shown.release();
    expect(cache.diagnostics().leased).toBe(0);
  } finally {
    cache.dispose();
  }
});

it("stops admission if checking an old reservation closes the cache", async () => {
  const { cache, pixels, transport } = fixture(400, true);
  const old = cache.acquirePixels({
    ...pixels,
    priority() {
      cache.dispose();
      return "obsolete";
    },
  });
  const next = cache.acquirePixels({ ...pixels, key: "next" });
  await Promise.all([old, next].map((job) => expect(job).rejects.toThrow("C04_RASTER_DISPOSED")));
  expect(transport.write).not.toHaveBeenCalled();
  expect(cache.diagnostics()).toEqual({ entries: 0, bytes: 0, pending: 0, leased: 0 });
});

it("shares the incoming key if a visibility callback already reserved it", async () => {
  const { cache, pixels, transport } = fixture(800, true);
  const next = { ...pixels, key: "next" };
  let nested: Promise<TextRasterLease> | undefined;
  try {
    const old = await cache.acquirePixels(pixels);
    old.release();
    const shared = cache.acquirePixels({
      ...pixels,
      key: "shared",
      priority() {
        nested ??= cache.acquirePixels(next);
        return "visible";
      },
    });
    const outer = cache.acquirePixels(next);
    expect(nested).toBeDefined();
    const [first, second, third] = await Promise.all([shared, nested!, outer]);
    expect(second.image).toBe(third.image);
    expect(transport.delete).toHaveBeenCalledExactlyOnceWith(old.image.uri);
    expect(transport.write).toHaveBeenCalledTimes(3);
    first.release();
    second.release();
    third.release();
    expect(cache.diagnostics()).toEqual({ entries: 2, bytes: 800, pending: 0, leased: 0 });
  } finally {
    cache.dispose();
  }
});

it("shares one cancellation error when a whole shelf retires before its mask draws", async () => {
  const { cache, pixels, transport } = fixture(400, true);
  const mask = { ...pixels, kind: "mask" as const };
  try {
    const removed = Array.from({ length: 40 }, () =>
      cache.acquirePixels({ ...mask, priority: () => "obsolete" }),
    );
    const results = await Promise.allSettled(removed);
    const reasons = new Set(results.map((item) => item.status === "rejected" && item.reason));
    expect([...reasons]).toEqual([expect.objectContaining({ code: "C04_RASTER_OBSOLETE" })]);
    expect(transport.write).not.toHaveBeenCalled();
    expect(cache.diagnostics()).toEqual({ entries: 0, bytes: 0, pending: 0, leased: 0 });
  } finally {
    cache.dispose();
  }
});

it("rejects only the caller whose visibility check failed on a shared image", async () => {
  const { cache, pixels, transport } = fixture(400, true);
  const failure = Error("Missing scene");
  try {
    const failed = cache.acquirePixels({
      ...pixels,
      priority() {
        throw failure;
      },
    });
    const shown = cache.acquirePixels({ ...pixels, priority: () => "visible" });
    await expect(failed).rejects.toBe(failure);
    const lease = await shown;
    expect(transport.write).toHaveBeenCalledTimes(1);
    lease.release();
    expect(cache.diagnostics().leased).toBe(0);
  } finally {
    cache.dispose();
  }
});

it("returns the full budget after a shared mask write fails and lets callers retry", async () => {
  const { cache, pixels, transport } = fixture(400, true);
  const failure = Error("Bitmap write refused");
  vi.mocked(transport.write).mockRejectedValueOnce(failure);
  const mask = { ...pixels, kind: "mask" as const };
  const shared = () => [
    cache.acquirePixels({ ...mask, priority: () => "covered" }),
    cache.acquirePixels({ ...mask, priority: () => "visible" }),
  ];
  try {
    const removed = cache.acquirePixels({ ...mask, priority: () => "obsolete" });
    await Promise.all([
      expect(removed).rejects.toThrow("C04_RASTER_OBSOLETE"),
      ...shared().map((job) => expect(job).rejects.toBe(failure)),
    ]);
    expect(transport.write).toHaveBeenCalledTimes(1);
    expect(cache.diagnostics()).toEqual({ entries: 0, bytes: 0, pending: 0, leased: 0 });

    const [covered, visible] = await Promise.all(shared());
    expect(covered.image).toBe(visible.image);
    expect(transport.write).toHaveBeenCalledTimes(2);
    expect(transport.delete).not.toHaveBeenCalled();
    covered.release();
    visible.release();
    expect(cache.diagnostics()).toEqual({ entries: 1, bytes: 400, pending: 0, leased: 0 });
  } finally {
    cache.dispose();
  }
});

it.each(["ready", "failed", "disposed"])(
  "keeps an active reservation between the last owner leaving and a new one arriving (%s)",
  async (outcome) => {
    const { cache, pixels, transport } = fixture(400, true);
    const failure = Error("Write failed");
    let finish!: () => void;
    const busy = new Promise<void>((resolve) => {
      finish = resolve;
    });
    vi.mocked(transport.write).mockImplementationOnce(async () => {
      await busy;
      if (outcome === "failed") throw failure;
      return "fixture:/shared.png";
    });
    const mask = { ...pixels, kind: "mask" as const };
    let current = true;
    const card = () =>
      cache.acquirePixels({ ...mask, priority: () => (current ? "visible" : "obsolete") });
    try {
      const first = card();
      await new Promise<void>((resolve) => setImmediate(resolve));
      expect(transport.write).toHaveBeenCalledOnce();
      current = false;
      const retired = Promise.allSettled([first, card()]);
      await new Promise<void>((resolve) => setImmediate(resolve));
      expect(cache.diagnostics()).toEqual({ entries: 1, bytes: 400, pending: 1, leased: 0 });
      for (const result of await retired)
        expect(result).toMatchObject({
          status: "rejected",
          reason: { code: "C04_RASTER_OBSOLETE" },
        });
      await expect(cache.acquirePixels({ ...pixels, key: "other" })).rejects.toThrow(
        "C04_RASTER_BUDGET",
      );
      current = true;
      const replacement = card();
      if (outcome === "disposed") cache.dispose();
      else finish();
      if (outcome === "ready") {
        const lease = await replacement;
        expect(lease.image.uri).toBe("fixture:/shared.png");
        lease.release();
        expect(cache.diagnostics()).toEqual({ entries: 1, bytes: 400, pending: 0, leased: 0 });
      } else {
        if (outcome === "failed") await expect(replacement).rejects.toBe(failure);
        else {
          // A transport can leave the active write pending after disposal.
          await expect(replacement).rejects.toThrow("C04_RASTER_DISPOSED");
          finish();
          await new Promise<void>((resolve) => setImmediate(resolve));
        }
        expect(cache.diagnostics()).toEqual({ entries: 0, bytes: 0, pending: 0, leased: 0 });
      }
      expect(transport.write).toHaveBeenCalledOnce();
      expect(transport.delete).not.toHaveBeenCalled();
    } finally {
      finish();
      cache.dispose();
    }
  },
);

it.each([400, 800])(
  "reserves one shared entry before a reentrant same-key draw (budget=%s)",
  async (maximum) => {
    const f = fixture(maximum);
    let nested: Promise<TextRasterLease> | undefined;
    try {
      const outer = f.cache.acquirePixels({
        ...f.pixels,
        pixels: () => {
          nested = f.cache.acquirePixels(f.pixels);
          return new Uint8Array(400);
        },
      });
      // Preserve the existing synchronous invocation contract while registering
      // identity before user code can acquire that identity again.
      expect(nested).toBeDefined();
      const [first, second] = await Promise.all([outer, nested!]);
      expect(first.image).toBe(second.image);
      expect(f.transport.write).toHaveBeenCalledTimes(1);
      expect(f.cache.diagnostics()).toEqual({ entries: 1, bytes: 400, pending: 0, leased: 1 });
      first.release();
      second.release();
      await f.cache.acquirePixels({ ...f.pixels, key: "replacement" });
      expect(f.cache.diagnostics().bytes).toBeLessThanOrEqual(maximum);
    } finally {
      f.cache.dispose();
    }
  },
);

it("does not write or repopulate the cache when a pixel callback disposes its owner", async () => {
  const f = fixture();
  await expect(
    f.cache.acquirePixels({
      ...f.pixels,
      pixels: () => {
        f.cache.dispose();
        return new Uint8Array(400);
      },
    }),
  ).rejects.toThrow("C04_RASTER_DISPOSED");
  expect(f.transport.write).not.toHaveBeenCalled();
  expect(f.cache.diagnostics()).toEqual({ entries: 0, bytes: 0, pending: 0, leased: 0 });
});

it("allows a distinct nested bitmap when both reserved entries fit", async () => {
  const f = fixture(800);
  let nested: Promise<TextRasterLease> | undefined;
  try {
    const outer = f.cache.acquirePixels({
      ...f.pixels,
      pixels: () => {
        nested = f.cache.acquirePixels({ ...f.pixels, key: "different" });
        return new Uint8Array(400);
      },
    });
    const [first, second] = await Promise.all([outer, nested!]);
    expect(first.image).not.toBe(second.image);
    expect(f.transport.write).toHaveBeenCalledTimes(2);
    expect(f.cache.diagnostics()).toEqual({ entries: 2, bytes: 800, pending: 0, leased: 2 });
    first.release();
    second.release();
  } finally {
    f.cache.dispose();
  }
});

it("reserves identity before an eviction callback reacquires the same new key", async () => {
  const f = fixture(),
    old = await f.cache.acquirePixels({ ...f.pixels, key: "old" });
  old.release();
  let nested: Promise<TextRasterLease> | undefined;
  const order: string[] = [];
  vi.mocked(f.transport.delete).mockImplementation(async () => {
    order.push("delete");
    nested = f.cache.acquirePixels(f.pixels);
  });
  vi.mocked(f.transport.write).mockImplementation(async (name) => {
    order.push("write");
    return "fixture:/" + name;
  });
  try {
    const outer = f.cache.acquirePixels(f.pixels);
    expect(nested).toBeDefined();
    const [first, second] = await Promise.all([outer, nested!]);
    expect(first.image).toBe(second.image);
    expect(order).toEqual(["delete", "write"]);
    expect(f.cache.diagnostics()).toEqual({ entries: 1, bytes: 400, pending: 0, leased: 1 });
    first.release();
    second.release();
  } finally {
    f.cache.dispose();
  }
});

it("tries every retired file after a delete throws and preserves the first error", async () => {
  const { cache, pixels, transport } = fixture(1200, true);
  const failure = Error("First deletion failed");
  try {
    const old = await Promise.all(
      ["a", "b", "c"].map((key) => cache.acquirePixels({ ...pixels, key })),
    );
    for (const lease of old) lease.release();
    vi.mocked(transport.delete)
      .mockImplementationOnce(() => {
        throw failure;
      })
      .mockImplementationOnce(() => {
        throw Error("Second deletion failed");
      });
    const wide = { ...pixels, width: 30, pixels: () => new Uint8Array(1200) };
    await expect(cache.acquirePixels(wide)).rejects.toBe(failure);
    expect(vi.mocked(transport.delete).mock.calls).toEqual(old.map(({ image }) => [image.uri]));
    expect(transport.write).toHaveBeenCalledTimes(3);
    expect(cache.diagnostics()).toEqual({ entries: 0, bytes: 0, pending: 0, leased: 0 });
    const retry = await cache.acquirePixels(wide);
    expect(transport.write).toHaveBeenCalledTimes(4);
    retry.release();
  } finally {
    cache.dispose();
  }
});

it("does not draw after an eviction callback retires the cache", async () => {
  const f = fixture(),
    old = await f.cache.acquirePixels({ ...f.pixels, key: "old" });
  old.release();
  const draw = vi.fn(() => new Uint8Array(400));
  vi.mocked(f.transport.delete).mockImplementation(async () => {
    f.cache.dispose();
  });
  await expect(f.cache.acquirePixels({ ...f.pixels, pixels: draw })).rejects.toThrow(
    "C04_RASTER_DISPOSED",
  );
  expect(draw).not.toHaveBeenCalled();
  expect(f.transport.write).toHaveBeenCalledTimes(1);
  expect(f.cache.diagnostics()).toEqual({ entries: 0, bytes: 0, pending: 0, leased: 0 });
});

it("preserves a throwing retired draw without subtracting an already cleared reservation", async () => {
  const f = fixture(),
    primary = Error("Draw failed after retirement");
  await expect(
    f.cache.acquirePixels({
      ...f.pixels,
      pixels: () => {
        f.cache.dispose();
        throw primary;
      },
    }),
  ).rejects.toBe(primary);
  expect(f.transport.write).not.toHaveBeenCalled();
  expect(f.cache.diagnostics()).toEqual({ entries: 0, bytes: 0, pending: 0, leased: 0 });
});

it("keeps text-mask retirement from restoring an entry or producing a negative byte budget", async () => {
  const f = fixture(10000);
  vi.mocked(f.transport.mask).mockImplementation(async (spec) => {
    f.cache.dispose();
    return new Uint8Array(spec.width * spec.height);
  });
  await expect(
    f.cache.acquire({
      width: 10,
      height: 10,
      style: { fontSize: 10, color: "white" },
      layout: { text: "a", lines: ["a"], width: 10, height: 10 },
      metrics: { lineHeight: 10, width: () => 10 },
    }),
  ).rejects.toThrow("C04_RASTER_DISPOSED");
  expect(f.transport.write).not.toHaveBeenCalled();
  expect(f.cache.diagnostics()).toEqual({ entries: 0, bytes: 0, pending: 0, leased: 0 });
});
