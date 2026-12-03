import { createElement as h } from "react";
import { expect, it, vi } from "vitest";
import type { roundedMask } from "../graphics/surfaces";
import { routeOf } from "../scene/focusRouterEvent";
import { RokuKeySession } from "../services/RokuKeySession";
import { RoutedSceneGraph } from "../testing/FocusRouterModel";
import type { RecordedSceneNode, RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import type { TVFocusScrollTarget } from "./nativeHostContext";
import { Pressable, View } from "./primitives";
import { ScrollView } from "./scrollView";

// A Roku places a nested mask from the outermost mask's origin. When the
// render thread scrolls a row inside a rounded clip, the rounded clips of the
// row's cards must move in the same transaction, or they are left behind
// until JavaScript commits.

const textFor = (scene: RecordingSceneGraph) => ({
  prepare() {},
  font: () => scene.root,
  preparedFieldFont: () => scene.root,
  readRetainedFontLineHeight: () => 20,
  fontAsset: () => "pkg:/fonts/test.ttf",
  metrics: () => ({ lineHeight: 20, width: () => 0 }),
});
const settle = async (root: ReturnType<typeof createNativeRoot>) => {
  for (let index = 0; index < 4; index++) {
    await root.whenCommitted();
    root.flush();
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
};

/** A rounded panel holding a row of six 100-point cards, each with a rounded 80-point clip. */
function Panel({ plan }: { plan: (target: TVFocusScrollTarget) => number | undefined }) {
  return h(
    View,
    { style: { width: 300, height: 120, borderRadius: 8, overflow: "hidden", padding: 10 } },
    h(
      ScrollView,
      {
        nativeID: "row",
        horizontal: true,
        style: { width: 280, height: 100, flexGrow: 0 },
        tvFocusScrollPlan: plan,
      },
      [0, 1, 2, 3, 4, 5].map((c) =>
        h(
          Pressable,
          { key: c, nativeID: `c${c}`, style: { width: 100, height: 100, padding: 10 } },
          h(View, { style: { width: 80, height: 80, borderRadius: 12, overflow: "hidden" } }),
        ),
      ),
    ),
  );
}

async function routed(plan: (target: TVFocusScrollTarget) => number | undefined) {
  const input = new NativeInput();
  const keys = new RokuKeySession();
  const scene: RoutedSceneGraph = new RoutedSceneGraph((event) =>
    keys.handle(String(event.key), event.press === true, (e) => input.dispatch(e), routeOf(event)),
  );
  const acquirePixels = vi.fn(async (mask: ReturnType<typeof roundedMask>) => ({
    image: { uri: "fixture:/" + mask.key, width: mask.width, height: mask.height, inset: 0 },
    release() {},
  }));
  const root = createNativeRoot(scene, {
    input,
    text: textFor(scene),
    viewport: { width: 640, height: 360 },
    graphics: { effects: true, composedMasks: true },
    textRaster: { acquire: vi.fn(), acquirePixels, dispose() {} },
  });
  const node = (id: string) => [...scene.nodes.values()].find((entry) => entry.fields.id === id)!;
  const masks = () =>
    [...scene.nodes.values()].filter((entry) => entry.type === "maskGroup") as RecordedSceneNode[];
  root.render(h(Panel, { plan }));
  await settle(root);
  // Readiness gates each clip's content on the mask bitmap's dimensions.
  for (const mask of masks()) {
    const size = mask.fields.maskSize as number[];
    root.runSync(() => {
      scene.emit(mask, "maskBitmapWidth", size[0]);
      scene.emit(mask, "maskBitmapHeight", size[1]);
    });
  }
  await settle(root);
  scene.router.setFocus(node("c0"));
  scene.router.flush();
  await settle(root);
  return {
    scene,
    root,
    // The card clips, in row order; the panel's own mask is the outermost.
    cardMasks: () => masks().filter((mask) => mask.fields.maskOffset !== undefined),
    close() {
      root.unmount();
      input.dispose();
    },
  };
}

const offsets = (masks: RecordedSceneNode[]) => masks.map((mask) => mask.fields.maskOffset);
const shifted = (dx: number) => [0, 1, 2, 3, 4, 5].map((c) => [20 + 100 * c + dx, 20]);

it("moves the row's nested masks with a render-thread scroll, before JavaScript follows", async () => {
  // Places the focused card 50 points in from the start of the row.
  const f = await routed((target) => Math.max(0, target.start - 50));
  try {
    const masks = f.cardMasks();
    expect(offsets(masks)).toEqual(shifted(0));
    f.scene.router.press("right");
    // The router wrote the row's translation and the masks in one move.
    expect(offsets(masks)).toEqual(shifted(-50));
    f.scene.router.flush();
    await settle(f.root);
    // JavaScript lands in the same place.
    expect(offsets(f.cardMasks())).toEqual(shifted(-50));
  } finally {
    f.close();
  }
});

it("puts the masks back with the row when JavaScript limits an offset beyond the range", async () => {
  const f = await routed(() => 1000);
  try {
    const masks = f.cardMasks();
    f.scene.router.press("right");
    expect(offsets(masks)).toEqual(shifted(-1000));
    f.scene.router.flush();
    await settle(f.root);
    // Six 100-point cards in a 280-point row scroll at most 320 points.
    expect(offsets(f.cardMasks())).toEqual(shifted(-320));
    // The next move again asks for 1000. JS is already at the limit, so its
    // offset does not render again. Restore both the row and its masks.
    f.scene.router.press("right");
    expect(offsets(f.cardMasks())).toEqual(shifted(-1000));
    f.scene.router.flush();
    await settle(f.root);
    expect(offsets(f.cardMasks())).toEqual(shifted(-320));
  } finally {
    f.close();
  }
});
