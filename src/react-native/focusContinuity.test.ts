import { createElement as h, Fragment, useLayoutEffect, type ReactNode } from "react";
import { expect, it } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { recordingRasters } from "./incrementalCommit.fixture";
import { NativeInput } from "./NativeInput";
import { useNativeHost, type NativeHostContextValue } from "./nativeHostContext";
import { Pressable, Text, View } from "./primitives";

const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Screens that replace each other while text bitmaps are still being prepared:
 * a control must always have focus, and a key pressed while it is being found
 * moves on from it instead of being lost.
 */
function fixture() {
  const scene = new RecordingSceneGraph();
  const input = new NativeInput();
  const rasters = recordingRasters(true);
  const font = scene.create("font");
  const text = {
    prepare() {},
    font: () => font,
    preparedFieldFont: () => font,
    readRetainedFontLineHeight: () => 20,
    metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 7 }),
  };
  const root = createNativeRoot(scene, {
    viewport: { width: 800, height: 600 },
    input,
    graphics: { effects: true, composedMasks: true },
    textRaster: rasters.provider,
    text,
  });
  const requests = () =>
    scene.operations
      .filter((operation) => operation.field === "gainFocus" && operation.value === true)
      .map((operation) => scene.nodes.get(operation.node)?.fields.id);
  let host: NativeHostContextValue | undefined;
  let duringCommit: (() => void) | undefined;
  const Probe = () => {
    host = useNativeHost();
    useLayoutEffect(() => {
      const work = duringCommit;
      duringCommit = undefined;
      work?.();
    });
    return null;
  };
  const button = (id: string, x: number, y: number) =>
    h(Pressable, {
      key: id,
      nativeID: id,
      style: { position: "absolute", left: x, top: y, width: 100, height: 40 },
    });
  /** A row of controls and a title drawn as a bitmap, which the fixture resolves on demand. */
  const screen = (ids: readonly string[], title: string, more = false, late?: () => void) =>
    h(
      Fragment,
      null,
      h(Probe, { key: "probe" }),
      ...ids.map((id, index) => button(id, 20 + 120 * index, 100)),
      ...(more ? [button("below-0", 20, 200), button("below-1", 140, 200)] : []),
      h(
        Text,
        { key: "title", nativeID: "title", style: { width: 300, height: 30, letterSpacing: 2 } },
        title,
      ),
      late
        ? h(View, {
            key: "late",
            style: { position: "absolute", left: 0, top: 300, width: 10, height: 10 },
            onLayout: late,
          })
        : null,
    );
  /** Resolve bitmaps until nothing waits for one. */
  const drain = async () => {
    for (let round = 0; round < 8; round++) {
      rasters.resolve();
      await Promise.race([root.whenCommitted(), tick(5)]);
      await tick();
    }
  };
  const press = (key: "right" | "left" | "back") => {
    input.dispatch({ key, phase: "down" });
    input.dispatch({ key, phase: "up" });
  };
  return {
    scene,
    input,
    root,
    rasters,
    requests,
    screen,
    drain,
    press,
    duringNextCommit(work: () => void) {
      duringCommit = work;
    },
    get host() {
      return host!;
    },
    async render(element: ReactNode) {
      root.render(element);
      await drain();
    },
    close() {
      root.unmount();
      input.dispose();
    },
  };
}

it("keeps a direction pressed while a focus request waits and applies it from the new control", async () => {
  const f = fixture();
  try {
    await f.render(f.screen(["card-0", "card-1", "card-2"], "One"));
    f.input.observeFocus("card-0", true);
    await f.drain();
    f.input.observeFocus("card-1", true);
    await f.drain();
    f.scene.operations.length = 0;
    // The next screen adds controls, and the application asks for one of them
    // before its commit is applied.
    const direct = process.env.RNR_TEST_ENGINE === "direct";
    let beforePublication: unknown[] | undefined;
    const requestAndPress = () => {
      f.host.requestFocus("below-0");
      f.press("right");
      beforePublication = f.requests();
    };
    // Each engine receives the key while the new control is still unpublished.
    // A direct render publishes before it returns, so dispatch from its layout effect.
    if (direct) f.duringNextCommit(requestAndPress);
    f.root.render(f.screen(["card-0", "card-1", "card-2"], "Two", true));
    await tick(10);
    if (!direct) requestAndPress();
    await tick(10);
    expect(beforePublication).toEqual([]);
    expect(f.requests()).toEqual(direct ? ["below-0"] : []);
    await f.drain();
    expect(f.requests()).toEqual(["below-0"]);
    f.input.observeFocus("below-0", true);
    await f.drain();
    expect(f.requests()).toEqual(["below-0", "below-1"]);
  } finally {
    f.close();
  }
});

it("gives focus to a control without waiting for the commits that follow a lost one", async () => {
  const f = fixture();
  try {
    await f.render(f.screen(["card-0", "card-1"], "One"));
    f.input.observeFocus("card-0", true);
    await f.drain();
    f.input.observeFocus("card-1", true);
    await f.drain();
    f.scene.operations.length = 0;
    // The commit that removes the focused control delivers a layout whose
    // callback starts the next commit, and that one's bitmap stays pending.
    f.root.render(
      f.screen(["card-0"], "One", false, () => f.root.render(f.screen(["card-0"], "Three"))),
    );
    await tick(10);
    // The direct commit already started the follow-up bitmap in onLayout.
    // Keep that lease outstanding while waiting for native focus recovery.
    if (process.env.RNR_TEST_ENGINE === "direct") expect(f.rasters.pending).toBeGreaterThan(0);
    else f.rasters.resolve();
    await tick(120);
    expect(f.rasters.pending).toBeGreaterThan(0);
    // Focus is found while that bitmap is pending.
    expect(f.requests()).toEqual(["card-0"]);
  } finally {
    f.close();
  }
});

it("delivers every Back of a burst while focus is being found", async () => {
  const f = fixture();
  try {
    let backs = 0;
    f.input.addBackHandler(() => {
      backs++;
      return true;
    });
    await f.render(f.screen(["card-0", "card-1"], "One"));
    f.input.observeFocus("card-1", true);
    await f.drain();
    f.root.render(f.screen(["card-0"], "Two"));
    await tick(10);
    f.input.observeFocus("card-1", false);
    for (let press = 0; press < 3; press++) f.press("back");
    await f.drain();
    expect(backs).toBe(3);
  } finally {
    f.close();
  }
});
