import { runInNewContext } from "node:vm";
import { setFlagsFromString } from "node:v8";
import { expect, it } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { Element } from "./node";
import { DirectScene } from "./scene";
import { preparedSpatialFocus } from "./spatialFocus";

const viewport = { width: 640, height: 360 };

function replaceTree(scene: DirectScene, fixedLabel: boolean) {
  function mount(text: string) {
    const branch = new Element(scene, "group", {});
    const label = new Element(scene, "label", {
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
    const dialog = new Element(scene, "group", {});
    const button = new Element(scene, "group", {});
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
