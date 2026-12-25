import { createElement as h, createRef, type ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { TextRasterLease, TextRasterProvider } from "../graphics/textRaster.types";
import type { SceneGraphPort, SceneNodeRef, SceneValue } from "../scene/sceneGraph.types";
import { RecordingSceneGraph, type RecordedSceneNode } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { imageProbeTimeoutMs } from "./imageProbe";
import { NativeInput } from "./NativeInput";
import type { NativeViewHandle } from "./nativeViewHandle";
import { clipRevealMs, Pressable, Text, View } from "./primitives";

type MaskRequest = Parameters<NonNullable<TextRasterProvider["acquirePixels"]>>[0];
type Bitmap = { uri: string; width: number; height: number };
type Pending = { bitmap: Bitmap; replied: boolean; reply(): void };

function reaches(node: RecordedSceneNode | undefined, ancestor: RecordedSceneNode): boolean {
  for (let at = node; at; at = at.parent ?? undefined) if (at === ancestor) return true;
  return false;
}

/** Records compositor transaction boundaries and only acknowledges drawable focus requests. */
class MaskPort extends RecordingSceneGraph {
  readonly maskBatches: { writes: string[]; active: string[] }[] = [];
  readonly acceptedFocus: string[] = [];
  private focus?: RecordedSceneNode;
  private batchDepth = 0;
  private readonly focusRequests: RecordedSceneNode[] = [];

  drawable(node: RecordedSceneNode | undefined): boolean {
    for (let at = node; at; at = at.parent ?? undefined) {
      if (at.fields.visible === false || at.fields.opacity === 0) return false;
      if (at === this.root) return true;
    }
    return false;
  }

  override set(ref: SceneNodeRef, field: string, value: SceneValue) {
    super.set(ref, field, value);
    if (field === "gainFocus" && value === true) this.focusRequests.push(this.nodes.get(ref.id)!);
  }

  override batch(work: () => void) {
    if (this.batchDepth) {
      work();
      return;
    }
    const start = this.operations.length;
    this.batchDepth++;
    try {
      super.batch(work);
    } finally {
      this.batchDepth--;
    }
    const writes = this.operations
      .slice(start)
      .flatMap((op) =>
        op.field === "maskUri" && typeof op.value === "string" && op.value ? [op.value] : [],
      );
    const active = [...this.nodes.values()].flatMap((node) =>
      node.type === "maskGroup" &&
      typeof node.fields.maskUri === "string" &&
      node.fields.maskUri &&
      reaches(node, this.root)
        ? [node.fields.maskUri]
        : [],
    );
    this.maskBatches.push({ writes, active });
  }

  observeFocus() {
    for (const node of this.focusRequests.splice(0)) {
      if (!this.drawable(node) || node.fields.focusable === false || node === this.focus) continue;
      if (this.focus) this.emit(this.focus, "focusedChild", "");
      this.focus = node;
      const id = String(node.fields.id);
      this.acceptedFocus.push(id);
      this.emit(node, "focusedChild", id);
    }
  }
}

function fixture(height = 1080, requestMaskRepaint?: SceneGraphPort["requestMaskRepaint"]) {
  const density = height / 1080;
  const scene = new MaskPort();
  if (requestMaskRepaint) Object.assign(scene, { requestMaskRepaint });
  const input = new NativeInput();
  const requests: Pending[] = [];
  const assets = new Map<string, Promise<Bitmap>>();
  const acquirePixels = async (request: MaskRequest): Promise<TextRasterLease> => {
    let asset = assets.get(request.key);
    if (!asset) {
      asset = new Promise((resolve) => {
        const { width, height } = request;
        const bitmap = { uri: `fixture:/mask-${requests.length + 1}.png`, width, height };
        const pending: Pending = {
          bitmap,
          replied: false,
          reply() {
            if (pending.replied) throw Error("Bitmap replied twice");
            pending.replied = true;
            resolve(bitmap);
          },
        };
        requests.push(pending);
      });
      assets.set(request.key, asset);
    }
    return { image: { ...(await asset), inset: 0 }, release() {} };
  };
  const root = createNativeRoot(scene, {
    input,
    viewport: { width: 1920, height: 1080 },
    ...(density === 1
      ? {}
      : {
          uiResolution: {
            width: 1280,
            height,
            scale: density,
            pixelScale: [density, density],
            offset: [0, 0],
          },
        }),
    graphics: { effects: true, composedMasks: true },
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: (s) => s.length * 7 }) },
    textRaster: { acquire: vi.fn(), acquirePixels, dispose() {} },
  });
  const node = (id: string) => [...scene.nodes.values()].find((n) => n.fields.id === id);
  const mask = (bitmap: Bitmap) =>
    [...scene.nodes.values()].find(
      (n) => n.type === "maskGroup" && n.fields.maskUri === bitmap.uri && reaches(n, scene.root),
    );
  const turns = async () => {
    // A planned render can still be waiting for a bitmap. Drain scheduled React
    // work without waiting on that barrier before the test delivers its reply.
    for (let i = 0; i < 4; i++) {
      await vi.advanceTimersByTimeAsync(1);
      root.flush();
      scene.observeFocus();
    }
  };
  const pair = () => {
    const next = requests.filter((request) => !request.replied);
    expect(next).toHaveLength(2);
    const outer = next.find(({ bitmap }) => bitmap.width === Math.round(300 * density))!;
    const inner = next.find(({ bitmap }) => bitmap.width === Math.round(180 * density))!;
    expect(outer).toBeDefined();
    expect(inner).toBeDefined();
    return { outer, inner };
  };
  const decode = async (bitmap: Bitmap, fields: "width" | "height" | "both" = "both") => {
    const n = mask(bitmap);
    expect(n, "The native mask must have an address before the decoder can reply").toBeDefined();
    if (fields !== "height") scene.emit(n!, "maskBitmapWidth", bitmap.width);
    if (fields !== "width") scene.emit(n!, "maskBitmapHeight", bitmap.height);
    await turns();
  };
  return {
    scene,
    root,
    input,
    node,
    mask,
    turns,
    pair,
    decode,
    requests,
    close() {
      root.unmount();
      input.dispose();
    },
  };
}

const style = { width: 300, height: 360, borderRadius: 28, overflow: "hidden" as const };
const caption = (id: string, text: string) => h(Text, { nativeID: id }, text);
function card(children: ReactNode = caption("avatar-name", "Alex"), hasBackground = false) {
  return h(
    View,
    {
      key: "card",
      nativeID: "card",
      style: { ...style, backgroundColor: hasBackground ? "#242832" : undefined },
    },
    h(View, { style: { width: 180, height: 180, borderRadius: 90, overflow: "hidden" } }, children),
  );
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

it.each([1080, 720])(
  "activates nested masks inside-out in one native batch at %sp",
  async (height) => {
    const f = fixture(height);
    try {
      f.root.render(card());
      await f.turns();
      const { outer, inner } = f.pair();
      outer.reply();
      await f.turns();
      expect(
        f.mask(outer.bitmap) !== undefined ||
          f.scene.maskBatches.some(({ active }) => active.includes(outer.bitmap.uri)),
        "The outer mask must stay inactive until the nested bitmap is available",
      ).toBe(false);
      expect(f.scene.drawable(f.node("avatar-name"))).toBe(false);
      inner.reply();
      await f.root.whenCommitted();
      await f.turns();
      const addresses = [inner.bitmap.uri, outer.bitmap.uri];
      const activation = f.scene.maskBatches
        .map(({ writes }) => writes.filter((uri) => addresses.includes(uri)))
        .filter((writes) => writes.length);
      expect(activation).toEqual([addresses]);
      expect(f.mask(outer.bitmap)).toBeDefined();
      expect(f.mask(inner.bitmap)).toBeDefined();
    } finally {
      f.close();
    }
  },
);

it.each(["outer", "inner"] as const)(
  "keeps nested content hidden until both masks decode (%s first)",
  async (first) => {
    const f = fixture();
    try {
      f.root.render(card());
      await f.turns();
      const bitmaps = f.pair();
      bitmaps.outer.reply();
      bitmaps.inner.reply();
      await f.root.whenCommitted();
      await f.turns();
      expect(f.scene.drawable(f.node("avatar-name"))).toBe(false);
      await f.decode(bitmaps[first].bitmap);
      expect(f.scene.drawable(f.node("avatar-name"))).toBe(false);
      const second = bitmaps[first === "outer" ? "inner" : "outer"].bitmap;
      await f.decode(second, "width");
      expect(f.scene.drawable(f.node("avatar-name"))).toBe(false);
      await f.decode(second, "height");
      expect(f.scene.drawable(f.node("avatar-name"))).toBe(true);
    } finally {
      f.close();
    }
  },
);

it("delivers a pending focus request after the control's two masks reveal", async () => {
  vi.stubGlobal("__RNR_PERF_TRACE__", true);
  const trace = vi.spyOn(console, "log").mockImplementation(() => {});
  const marks = (name: string) =>
    trace.mock.calls
      .map(([line]) => String(line))
      .filter((line) => line.startsWith(`RNR_T ${name} `));
  const f = fixture();
  const outside = createRef<NativeViewHandle>();
  const inside = createRef<NativeViewHandle>();
  const button = (id: string, ref: typeof inside) =>
    h(Pressable, { nativeID: id, ref, onPress() {}, style: { width: 90, height: 35 } });
  const screen = (showCard: boolean) =>
    h(
      View,
      null,
      h(View, { key: "outside" }, button("outside", outside)),
      showCard ? card(button("inside", inside)) : null,
    );
  try {
    f.root.render(screen(false));
    await f.root.whenCommitted();
    outside.current!.requestTVFocus();
    await f.turns();
    expect(f.input.focusedID).toBe("outside");

    trace.mockClear();
    f.root.render(screen(true));
    await f.turns();
    const { outer, inner } = f.pair();
    expect(inside.current).toBeDefined();
    const direct = process.env.RNR_TEST_ENGINE === "direct";
    if (direct) inside.current!.requestTVFocus();
    await f.turns();
    expect(f.input.focusedID).toBe("outside");
    expect(marks("focus-deferred")).toEqual(
      direct ? [expect.stringContaining("id=inside count=1")] : [],
    );
    expect(marks("settled")).toHaveLength(0);

    outer.reply();
    inner.reply();
    await f.root.whenCommitted();
    await f.turns();
    await f.decode(outer.bitmap);
    expect(f.input.focusedID).toBe("outside");
    if (direct) expect(marks("settled")).toHaveLength(0);
    await f.decode(inner.bitmap);
    expect(f.scene.drawable(f.node("inside"))).toBe(true);
    if (!direct) {
      // Planned provides the settled focus control for the direct pending request.
      inside.current!.requestTVFocus();
      await f.turns();
    }
    expect(f.input.focusedID).toBe("inside");
    expect(f.scene.acceptedFocus).toEqual(["outside", "inside"]);
    expect(marks("settled").at(-1)).toContain("pending=0");
    expect(marks("focus-issued")).toEqual([expect.stringContaining("id=inside via=js")]);
    expect(marks("focus-acknowledged")).toEqual([
      expect.stringContaining("id=inside via=observation"),
    ]);
    expect(marks("focus-deferred")).toHaveLength(direct ? 1 : 0);
  } finally {
    f.close();
    trace.mockRestore();
    vi.unstubAllGlobals();
  }
});

it("focuses an unmasked control in the direct commit turn while sibling rasters are pending", async () => {
  const f = fixture();
  const direct = process.env.RNR_TEST_ENGINE === "direct";
  try {
    const start = Date.now();
    f.root.render(
      h(
        View,
        null,
        card(),
        h(Pressable, {
          nativeID: "outside",
          hasTVPreferredFocus: true,
          style: { width: 90, height: 35 },
        }),
      ),
    );
    const { outer, inner } = f.pair();
    expect(f.scene.maskBatches.flatMap(({ writes }) => writes)).toEqual([]);
    if (direct) {
      const outside = f.node("outside")!;
      expect(
        f.scene.operations
          .filter(({ field, value }) => field === "gainFocus" && value === true)
          .map(({ node }) => node),
      ).toEqual([outside.id]);
      expect(f.input.focusedID).toBeNull();
      f.scene.observeFocus();
      expect(f.input.focusedID).toBe("outside");
      expect(Date.now()).toBe(start);
      expect(f.requests.filter(({ replied }) => !replied)).toHaveLength(2);
    }
    outer.reply();
    inner.reply();
    await f.root.whenCommitted();
    await f.turns();
    expect(f.scene.acceptedFocus).toEqual(["outside"]);
  } finally {
    f.close();
  }
});

it("draws the nested content after clearing and retrying unacknowledged masks", async () => {
  const f = fixture();
  try {
    f.root.render(card());
    await f.turns();
    const first = f.pair();
    first.outer.reply();
    first.inner.reply();
    await f.root.whenCommitted();
    await f.turns();
    expect(f.scene.drawable(f.node("avatar-name"))).toBe(false);
    const original = [first.outer.bitmap, first.inner.bitmap].map((bitmap) => {
      const node = f.mask(bitmap)!;
      const path = new Set<number>();
      for (let at: RecordedSceneNode | null = node; at; at = at.parent) path.add(at.id);
      return { node, path };
    });
    const firstRetryBatch = f.scene.maskBatches.length;
    const firstRetryOperation = f.scene.operations.length;
    await vi.advanceTimersByTimeAsync(imageProbeTimeoutMs);
    await f.turns();
    for (const request of f.requests) if (!request.replied) request.reply();
    await f.root.whenCommitted();
    await f.turns();
    const current = [first.outer.bitmap.width, first.inner.bitmap.width].map(
      (width) =>
        [...f.requests].reverse().find(({ bitmap }) => bitmap.width === width && f.mask(bitmap))!
          .bitmap,
    );
    const retry = f.scene.operations.slice(firstRetryOperation);
    for (const { node, path } of original) {
      expect(
        retry.some(
          (op) =>
            (op.operation === "remove" && path.has(op.node)) ||
            (op.node === node.id && op.field === "maskUri" && !op.value),
        ),
        "A retry must clear the old URI or detach its old native subtree",
      ).toBe(true);
    }
    const reactivated = f.scene.maskBatches.slice(firstRetryBatch).flatMap(({ writes }) => writes);
    expect(reactivated).toEqual(expect.arrayContaining(current.map(({ uri }) => uri)));
    expect(f.scene.drawable(f.node("avatar-name"))).toBe(false);
    await f.decode(current[0]);
    expect(f.scene.drawable(f.node("avatar-name"))).toBe(false);
    await f.decode(current[1]);
    expect(f.scene.drawable(f.node("avatar-name"))).toBe(true);
  } finally {
    f.close();
  }
});

it("uses the current sibling order if the card moves before its masks attach", async () => {
  const f = fixture();
  const row = (order: string[], paint: boolean) =>
    h(
      View,
      { nativeID: "row", style: { flexDirection: "row" } },
      ...order.map((id) =>
        id === "card"
          ? card(caption("avatar-name", "Alex"), paint)
          : h(View, { key: id, nativeID: id, style: { width: 30, height: 20 } }),
      ),
    );
  try {
    f.root.render(row(["before", "card", "old-anchor", "after"], false));
    await f.turns();
    f.root.render(row(["after", "added", "card", "before"], true));
    await f.turns();
    for (const request of f.requests) if (!request.replied) request.reply();
    await f.root.whenCommitted();
    await f.turns();
    const active = (width: number) =>
      [...f.requests].reverse().find(({ bitmap }) => bitmap.width === width && f.mask(bitmap))!
        .bitmap;
    await f.decode(active(300));
    await f.decode(active(180));
    expect(f.scene.drawable(f.node("avatar-name"))).toBe(true);
    expect(f.node("row")?.children.map((child) => child.fields.id)).toEqual([
      "after",
      "added",
      "card",
      "before",
    ]);
    expect(f.node("card")?.children.map((child) => child.type)).toEqual(["rectangle", "maskGroup"]);
    expect(f.node("old-anchor")).toBeUndefined();
  } finally {
    f.close();
  }
});

it("does not steal focus on mask reveal after a newer request", async () => {
  const f = fixture();
  const requested = createRef<NativeViewHandle>();
  const replacement = createRef<NativeViewHandle>();
  const button = (id: string, ref: typeof requested) =>
    h(Pressable, { nativeID: id, ref, onPress() {}, style: { width: 90, height: 35 } });
  try {
    f.root.render(
      h(View, null, card(button("inside", requested)), button("replacement", replacement)),
    );
    await f.turns();
    const { outer, inner } = f.pair();
    if (process.env.RNR_TEST_ENGINE === "direct") requested.current!.requestTVFocus();
    outer.reply();
    inner.reply();
    await f.root.whenCommitted();
    replacement.current!.requestTVFocus();
    await f.turns();
    expect(f.input.focusedID).toBe("replacement");
    await f.decode(outer.bitmap);
    await f.decode(inner.bitmap);
    expect(f.scene.drawable(f.node("inside"))).toBe(true);
    expect(f.input.focusedID).toBe("replacement");
    expect(f.scene.acceptedFocus).toEqual(["replacement"]);
  } finally {
    f.close();
  }
});

// Planned holds the whole commit for these bitmaps.
it.runIf(process.env.RNR_TEST_ENGINE === "direct")(
  "draws the content of a rounded clip with square corners while its mask is late",
  async () => {
    const repaint = vi.fn();
    const f = fixture(1080, repaint);
    try {
      f.root.render(card());
      await f.turns();
      const { outer, inner } = f.pair();
      await vi.advanceTimersByTimeAsync(clipRevealMs - 100);
      await f.turns();
      expect(f.scene.drawable(f.node("avatar-name"))).toBe(false);
      await vi.advanceTimersByTimeAsync(100);
      await f.turns();
      expect(f.scene.drawable(f.node("avatar-name"))).toBe(true);

      // The masks still apply when they arrive, and the content never leaves.
      const name = f.node("avatar-name");
      outer.reply();
      inner.reply();
      await f.root.whenCommitted();
      await f.turns();
      expect(f.mask(outer.bitmap)).toBeDefined();
      expect(f.mask(inner.bitmap)).toBeDefined();
      expect(f.scene.drawable(name)).toBe(true);
      repaint.mockClear();
      await f.decode(outer.bitmap);
      await f.decode(inner.bitmap);
      expect(f.scene.drawable(name)).toBe(true);
      expect(f.node("avatar-name")).toBe(name);
      // The firmware does not draw a decoded mask by itself.
      expect(repaint).toHaveBeenCalled();
    } finally {
      f.close();
    }
  },
);

it.runIf(process.env.RNR_TEST_ENGINE === "direct")(
  "shows the clips of one screen together when their masks are late",
  async () => {
    const f = fixture();
    const ids = Array.from({ length: 12 }, (_, index) => `late-${index}`);
    try {
      f.root.render(
        h(
          View,
          null,
          ...ids.map((id, index) =>
            h(
              View,
              {
                key: id,
                style: { width: 100 + index, height: 80, borderRadius: 10, overflow: "hidden" },
              },
              caption(id, "Poster"),
            ),
          ),
        ),
      );
      await f.turns();
      const batches = f.scene.maskBatches.length;
      await vi.advanceTimersByTimeAsync(clipRevealMs);
      await f.turns();
      expect(ids.filter((id) => !f.scene.drawable(f.node(id)))).toEqual([]);
      expect(f.scene.maskBatches.length - batches).toBe(1);
    } finally {
      f.close();
    }
    expect(vi.getTimerCount()).toBe(0);
  },
);

it.runIf(process.env.RNR_TEST_ENGINE === "direct")(
  "gives a late clip's control the focus it was asked for",
  async () => {
    const f = fixture();
    const inside = createRef<NativeViewHandle>();
    const button = (id: string, props: object) =>
      h(Pressable, { nativeID: id, onPress() {}, style: { width: 90, height: 35 }, ...props });
    try {
      f.root.render(
        h(
          View,
          null,
          button("outside", { hasTVPreferredFocus: true }),
          card(button("inside", { ref: inside })),
        ),
      );
      await f.turns();
      inside.current!.requestTVFocus();
      await f.turns();
      expect(f.input.focusedID).toBe("outside");
      await vi.advanceTimersByTimeAsync(clipRevealMs);
      await f.turns();
      expect(f.input.focusedID).toBe("inside");
    } finally {
      f.close();
    }
  },
);
