import { DirectFonts } from "./fonts";
import { layoutText } from "../layout/textLayout";
import type { PreparedTextMetrics } from "../layout/preparedTextMetrics";
import { runInNewContext } from "node:vm";
import { setFlagsFromString } from "node:v8";
import { expect, it } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import type { Element } from "./node";
import { DirectScene } from "./scene";
import { preparedSpatialFocus } from "./spatialFocus";

const viewport = { width: 640, height: 360 };

it("keeps common placement fields stable and allocates specialized state on demand", () => {
  const scene = new DirectScene(new RecordingSceneGraph(), {
    viewport,
    text: { prepare() {}, metrics: () => ({ lineHeight: 18, width: () => 20 }) },
  });
  try {
    const a = scene.create("group", {});
    const b = scene.create("group", {});
    expect(a.children).not.toBe(b.children);
    expect(a.applied).not.toBe(b.applied);
    expect(a.handle.nativeRef).toBeNull();
    for (const key of ["parent", "nativeParent", "layout", "rect", "placementID"])
      expect(Object.hasOwn(a, key), key).toBe(true);
    for (const key of ["inlineInk", "heldNodes", "scrollLayers", "systemFit", "rawPreparedFields"])
      expect(Object.hasOwn(a, key), key).toBe(false);
    for (const key of ["baseline", "sensitiveChildren"])
      expect(Object.hasOwn(scene.layout.root, key), key).toBe(false);
    scene.insert(scene.root, a);
    scene.flush();
    expect(a.handle.nativeRef).toBe(a.ref);
    expect(a.ref).not.toBeNull();
    expect(b.handle.nativeRef).toBeNull();
    const box = a.layout!;
    scene.remove(scene.root, a);
    scene.flush();
    expect(a.handle.nativeRef).toBeNull();
    expect(Object.hasOwn(a, "heldNodes")).toBe(false);
    expect(Object.hasOwn(a, "collectionWakeups")).toBe(false);
    expect(Object.hasOwn(box, "sensitiveChildren")).toBe(false);
    expect(Object.hasOwn(box, "baseline")).toBe(false);

    scene.insert(scene.root, b);
    scene.flush();
    b.collectionWakeups = new Set();
    b.heldNodes = new Set();
    scene.remove(scene.root, b);
    scene.flush();
    expect(b.heldNodes).toBeUndefined();
    expect(b.collectionWakeups).toBeUndefined();
  } finally {
    scene.fonts.dispose();
    scene.layout.dispose();
  }
});

function replaceTree(scene: DirectScene, fixedLabel: boolean) {
  function mount(text: string) {
    const branch = scene.create("group", {});
    const label = scene.create("label", {
      layout: {
        scalarText: text,
        style: fixedLabel ? { width: 160, height: 32 } : { alignSelf: "flex-start" },
      },
    });
    scene.insert(branch, label);
    scene.insert(scene.root, branch);
    scene.flush();
    return { branch, label };
  }

  const old = mount("Retired title");
  scene.remove(scene.root, old.branch);
  const current = mount("Current title");
  expect(old.branch.attached).toBe(false);
  expect(old.label.ref).toBeNull();
  expect(current.label.ref).not.toBeNull();
  expect(Boolean(current.label.layout?.measure)).toBe(!fixedLabel);
  if (fixedLabel) expect(current.label.applied.font).toBe(old.label.applied.font);

  return new WeakRef(old.branch);
}

async function expectCollected(ref: WeakRef<Element>) {
  setFlagsFromString("--expose_gc");
  const collect: () => void = runInNewContext("gc");
  for (let attempt = 0; attempt < 4; attempt++) {
    // WeakRef targets stay alive for the job that last read or created them.
    await new Promise<void>((resolve) => setImmediate(resolve));
    collect();
    if (ref.deref() === undefined) return;
  }
  expect(ref.deref()).toBeUndefined();
}

it("collects a retired tree while the shared drawing font still observes invalidation", async () => {
  const invalidations = new Set<() => void>();
  const port = new RecordingSceneGraph();
  const scene = new DirectScene(port, {
    viewport,
    text: {
      prepare() {},
      metrics: () => ({ lineHeight: 16, width: (value) => value.length * 8 }),
      fontAsset: () => "pkg:/fonts/title.ttf",
      observeLabelFont(_ref, invalidate) {
        invalidations.add(invalidate);
        return () => invalidations.delete(invalidate);
      },
      displayScale: 2 / 3,
    },
  });

  await expectCollected(replaceTree(scene, true));
  expect(invalidations.size).toBe(1);
  for (const invalidate of invalidations) invalidate();
  scene.flush();
  expect(port.root.children.some((node) => node.type === "font")).toBe(true);
  scene.remove(scene.root, scene.root.children[0]);
  scene.flush();
  expect(invalidations.size).toBe(1);
  scene.fonts.dispose();
  scene.layout.dispose();
  expect(invalidations.size).toBe(0);
});

it("collects a retired tree while Yoga still measures a replacement label", async () => {
  const scene = new DirectScene(new RecordingSceneGraph(), {
    viewport,
    text: {
      prepare() {},
      metrics: () => ({ lineHeight: 16, width: (value) => value.length * 8 }),
    },
  });

  await expectCollected(replaceTree(scene, false));
  const current = scene.root.children[0];
  expect(current.kind).toBe("element");
  if (current.kind === "element") expect(current.children[0].kind).toBe("element");
  scene.remove(scene.root, current);
  scene.flush();
  scene.layout.dispose();
});

it("collects a dismissed focus candidate before preparing another candidate pool", async () => {
  const scene = new DirectScene(new RecordingSceneGraph(), {
    viewport,
    text: {
      prepare() {},
      metrics: () => ({ lineHeight: 16, width: () => 8 }),
    },
  });
  const findTarget = preparedSpatialFocus();
  const origin = { x: 0, y: 0, width: 20, height: 20 };
  const target = { ...origin, x: 40 };
  function dismiss() {
    const dialog = scene.create("group", {});
    const button = scene.create("group", {});
    scene.insert(dialog, button);
    scene.insert(scene.root, dialog);
    scene.flush();
    expect(button.ref).not.toBeNull();
    const placement = { global: target, node: button };
    expect(findTarget([["dismiss", placement]], origin, "right")).toBe("dismiss");
    scene.remove(scene.root, dialog);
    scene.flush();
    expect(button.attached).toBe(false);
    expect(button.ref).toBeNull();
    return new WeakRef(dialog);
  }

  try {
    await expectCollected(dismiss());
    expect(findTarget([["current", { global: target }]], origin, "right")).toBe("current");
  } finally {
    scene.layout.dispose();
  }
});

it("releases a removed mask before its late repaint checks visibility", async () => {
  const checks: (() => boolean)[] = [];
  const scene = new DirectScene(
    Object.assign(new RecordingSceneGraph(), {
      requestMaskRepaint: (visible: () => boolean) => checks.push(visible),
    }),
    { viewport, text: { prepare() {}, metrics: () => ({ lineHeight: 18, width: () => 20 }) } },
  );
  function reveal() {
    const mask = scene.create("maskGroup", { layout: { composedMask: true } });
    const child = scene.create("group", { layout: { maskReadiness: true } });
    scene.insert(mask, child);
    scene.insert(scene.root, mask);
    scene.flush();
    expect(checks.at(-1)?.()).toBe(true);
    scene.remove(scene.root, mask);
    scene.flush();
    return new WeakRef(child);
  }
  await expectCollected(reveal());
  expect(checks.at(-1)?.()).toBe(false);
  scene.layout.dispose();
});

it("retires owned paragraphs on size eviction and on disposal even without drawing nodes", () => {
  const fonts = new DirectFonts(
    {
      prepare() {},
      fontAsset: () => "pkg:/a.ttf",
      fontFamily: () => "a",
      metrics() {
        throw Error("unexpected fallback");
      },
    },
    new RecordingSceneGraph(),
    {
      a: {
        units: 1000,
        ascent: 800,
        descent: -200,
        gap: 0,
        missing: 500,
        ascii: String.fromCharCode(500).repeat(128),
        ranges: [],
      },
    },
  );
  const title = "one two three four five";
  const fill = (n: number) => {
    const metrics: PreparedTextMetrics = fonts.metrics({ fontSize: n });
    layoutText(title, {}, metrics, 45);
    expect(metrics.paragraphs!.size).toBe(1);
    return metrics;
  };
  const old = fill(16);
  for (let i = 17; i < 144; i++) fonts.metrics({ fontSize: i });
  const last = fill(144);
  expect(old.paragraphs!.size).toBe(0);
  fonts.dispose();
  layoutText(title, {}, last, 45);
  expect(last.paragraphs!.size).toBe(0);
});
