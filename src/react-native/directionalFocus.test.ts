import { createElement, createRef, type ReactNode } from "react";
import { expect, it } from "vitest";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import { useNativeHost, type NativeHostContextValue } from "./nativeHostContext";
import { Pressable, Text, View } from "./primitives";
import { findNodeHandle, type NativeViewHandle } from "./nativeViewHandle";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { ScrollView } from "./scrollView";

const text = { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 0 }) };
const tile = (id: string, x: number, y: number, extra: Record<string, unknown> = {}) =>
  createElement(Pressable, {
    key: id,
    nativeID: id,
    style: { position: "absolute", left: x, top: y, width: 40, height: 40 },
    ...extra,
  });
function fixture() {
  const scene = new RecordingSceneGraph(),
    input = new NativeInput();
  const root = createNativeRoot(scene, { input, text, viewport: { width: 640, height: 360 } });
  let host: NativeHostContextValue;
  function Probe() {
    host = useNativeHost();
    return null;
  }
  return {
    scene,
    input,
    async render(children: ReactNode) {
      root.render(
        createElement(View, { style: { width: 640, height: 360 } }, createElement(Probe), children),
      );
      await root.whenCommitted();
      scene.operations.length = 0;
    },
    placement: (id: string) => host.placement(id),
    observe(id: string) {
      input.observeFocus(id, true);
    },
    requests: () =>
      scene.operations
        .filter((op) => op.field === "gainFocus")
        .map((op) => scene.nodes.get(op.node)!.fields.id),
    close() {
      root.unmount();
      input.dispose();
      expect(scene.nodes.size).toBe(1);
      expect(scene.listenerCount).toBe(0);
    },
  };
}

it("publishes and updates ScrollView's nextFocusUp link on its outer viewport", async () => {
  const f = fixture();
  const destination = createRef<NativeViewHandle>();
  const render = (tag?: number | null) =>
    f.render([
      tile("destination", 20, 10, { ref: destination }),
      createElement(ScrollView, {
        key: "scroll",
        nativeID: "scroll",
        style: { width: 200, height: 100 },
        ...(tag === undefined ? {} : { nextFocusUp: tag }),
      }),
    ]);
  try {
    await render();
    const tag = findNodeHandle(destination.current);
    expect(typeof tag).toBe("number");
    await render(tag);
    expect(f.placement("scroll")?.focusTargets?.up).toBe(tag);
    await render(null);
    expect(f.placement("scroll")?.focusTargets?.up).toBeNull();
    await render();
    expect(f.placement("scroll")?.focusTargets).toBeUndefined();
  } finally {
    f.close();
  }
});

it.each(["up", "right", "down", "left"] as const)(
  "requests the committed spatial %s neighbor without fabricating focus",
  async (direction) => {
    const f = fixture();
    try {
      await f.render([
        tile("origin", 100, 100),
        tile("up", 100, 20),
        tile("right", 180, 100),
        tile("down", 100, 180),
        tile("left", 20, 100),
      ]);
      f.observe("origin");
      expect(f.input.dispatch({ key: direction, phase: "down" })).toBe(true);
      expect(f.requests()).toEqual([direction]);
      expect(f.input.focusedID).toBe("origin");
      f.observe(direction);
      expect(f.input.focusedID).toBe(direction);
    } finally {
      f.close();
    }
  },
);

it("keeps declared and imperative links ahead of geometry, including explicit stops and stale destinations", async () => {
  const f = fixture(),
    origin = createRef<NativeViewHandle>(),
    far = createRef<NativeViewHandle>();
  try {
    await f.render([
      tile("origin", 20, 100, { ref: origin }),
      tile("near", 100, 100),
      tile("far", 200, 100, { ref: far }),
    ]);
    await f.render([
      tile("origin", 20, 100, { ref: origin, nextFocusRight: findNodeHandle(far.current) }),
      tile("near", 100, 100),
      tile("far", 200, 100, { ref: far }),
    ]);
    f.observe("origin");
    f.input.dispatch({ key: "right", phase: "down" });
    expect(f.requests()).toEqual(["far"]);
    f.observe("far");
    f.observe("origin");
    f.scene.operations.length = 0;
    origin.current!.setNativeProps({ nextFocusRight: null });
    expect(f.input.dispatch({ key: "right", phase: "down" })).toBe(true);
    expect(f.requests()).toEqual([]);
    origin.current!.setNativeProps({ nextFocusRight: 999999 });
    f.input.dispatch({ key: "right", phase: "down" });
    expect(f.requests()).toEqual([]);
  } finally {
    f.close();
  }
});

it("skips disabled, hidden, nonfocusable, zero-area and modal-excluded candidates", async () => {
  const f = fixture();
  try {
    await f.render(
      createElement(View, { "aria-modal": true }, [
        tile("origin", 20, 100),
        tile("disabled", 70, 100, { disabled: true }),
        tile("hidden", 80, 100, { style: { display: "none" } }),
        tile("inert", 90, 100, { focusable: false }),
        tile("empty", 95, 100, {
          style: { position: "absolute", left: 95, top: 100, width: 0, height: 40 },
        }),
        tile("inside", 200, 100),
      ]),
    );
    // Outside is physically closer but belongs to the blocked background.
    await f.render([
      tile("outside", 100, 100),
      createElement(View, { key: "modal", "aria-modal": true }, [
        tile("origin", 20, 100),
        tile("disabled", 70, 100, { disabled: true }),
        tile("hidden", 80, 100, { style: { display: "none" } }),
        tile("inert", 90, 100, { focusable: false }),
        tile("empty", 95, 100, {
          style: { position: "absolute", left: 95, top: 100, width: 0, height: 40 },
        }),
        tile("inside", 200, 100),
      ]),
    ]);
    f.observe("origin");
    f.input.dispatch({ key: "right", phase: "down" });
    expect(f.requests()).toEqual(["inside"]);
  } finally {
    f.close();
  }
});

it("ranks aligned candidates deterministically and uses updated transformed bounds", async () => {
  const f = fixture();
  try {
    const render = (translation: number) =>
      f.render([
        tile("origin", 20, 100),
        tile("diagonal", 75, 10),
        tile("first", 150, 100, {
          style: {
            position: "absolute",
            left: 150,
            top: 100,
            width: 40,
            height: 40,
            transform: [{ translateX: translation }],
          },
        }),
        tile("second", 150, 100),
      ]);
    await render(0);
    f.observe("origin");
    f.input.dispatch({ key: "right", phase: "down" });
    expect(f.requests()).toEqual(["first"]);
    f.observe("first");
    f.observe("origin");
    await render(-250);
    f.input.dispatch({ key: "right", phase: "down" });
    expect(f.requests()).toEqual(["second"]);
  } finally {
    f.close();
  }
});

it("leaves a terminal direction unhandled and never treats a release as navigation", async () => {
  const f = fixture();
  try {
    await f.render([tile("origin", 20, 100), tile("right", 100, 100)]);
    f.observe("origin");
    expect(f.input.dispatch({ key: "left", phase: "down" })).toBe(false);
    expect(f.input.dispatch({ key: "right", phase: "up" })).toBe(false);
    expect(f.requests()).toEqual([]);
  } finally {
    f.close();
  }
});

it("lets a shared input observer own a direction and moves focus off a disabled source", async () => {
  const f = fixture();
  try {
    await f.render([tile("origin", 20, 100), tile("right", 100, 100)]);
    f.observe("origin");
    const release = f.input.subscribe((event) => event.eventType === "right");
    expect(f.input.dispatch({ key: "right", phase: "down" })).toBe(true);
    expect(f.requests()).toEqual([]);
    release();
    await f.render([tile("origin", 20, 100, { disabled: true }), tile("right", 100, 100)]);
    // As on tvOS and Android TV, a key with no usable focused control gives
    // focus to one instead of being lost.
    expect(f.input.dispatch({ key: "right", phase: "down" })).toBe(true);
    expect(f.requests()).toEqual(["right"]);
  } finally {
    f.close();
  }
});

it("retires a held Select on spatial movement and waits for observed focus before activation", async () => {
  const f = fixture(),
    activations: string[] = [];
  try {
    await f.render([
      tile("origin", 20, 100, { onPress: () => activations.push("origin") }),
      tile("right", 100, 100, { onPress: () => activations.push("right") }),
    ]);
    f.observe("origin");
    f.input.dispatch({ key: "select", phase: "down" });
    f.input.dispatch({ key: "right", phase: "down" });
    f.input.dispatch({ key: "select", phase: "up" });
    expect(f.requests()).toEqual(["right"]);
    expect(activations).toEqual([]);
    f.observe("right");
    f.input.dispatch({ key: "select", phase: "down" });
    f.input.dispatch({ key: "select", phase: "up" });
    expect(activations).toEqual(["right"]);
    f.input.setActive(false);
    f.scene.operations.length = 0;
    expect(f.input.dispatch({ key: "left", phase: "down" })).toBe(false);
    expect(f.requests()).toEqual([]);
  } finally {
    f.close();
  }
});

it("activates the observed destination once after a queued reversal and Select", async () => {
  const f = fixture();
  const activations: string[] = [];
  const labels = ["first", "second", "third", "fourth"];
  try {
    await f.render(
      labels.map((label, index) =>
        tile(label, 20 + index * 100, 100, { onPress: () => activations.push(label) }),
      ),
    );
    f.observe("first");
    for (const key of ["right", "right", "right", "left", "select"] as const) {
      expect(f.input.dispatch({ key, phase: "down" })).toBe(true);
      f.input.dispatch({ key, phase: "up" });
    }
    expect(f.requests()).toEqual(["second"]);
    // Each observation arrives in its own task, as it does on a device, so the
    // queued key that follows it replays after its render.
    const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0));
    for (const label of ["second", "third", "fourth"]) {
      f.observe(label);
      await nextTask();
      expect(activations).toEqual([]);
    }
    f.observe("third");
    await nextTask();
    expect(f.requests()).toEqual(["second", "third", "fourth", "third"]);
    expect(activations).toEqual(["third"]);
  } finally {
    f.close();
  }
});

it("moves one control per press while a commit waits for text rasters", async () => {
  // A real screen often has letter-spaced or shadowed text, so a commit can
  // wait for rasters for a second or more. Directions pressed meanwhile must
  // each move on from where the previous one lands, not collapse into one move.
  const scene = new RecordingSceneGraph(),
    input = new NativeInput();
  const pending: (() => void)[] = [];
  const root = createNativeRoot(scene, {
    input,
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 8 }) },
    viewport: { width: 640, height: 360 },
    textRaster: {
      acquire: (request) =>
        new Promise((resolve) =>
          pending.push(() =>
            resolve({
              image: { uri: "fixture:/" + request.layout.text, width: 100, height: 20, inset: 0 },
              release() {},
            }),
          ),
        ),
      dispose() {},
    },
  });
  const labels = ["first", "second", "third", "fourth"];
  const screen = (title: string) =>
    createElement(
      View,
      { style: { width: 640, height: 360 } },
      createElement(
        Text,
        {
          key: "title",
          style: {
            position: "absolute",
            left: 0,
            top: 0,
            width: 100,
            height: 20,
            letterSpacing: 1,
          },
        },
        title,
      ),
      ...labels.map((label, index) => tile(label, 20 + index * 100, 100)),
    );
  const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0));
  const settle = async () => {
    for (let turn = 0; turn < 10; turn++) {
      await nextTask();
      while (pending.length) pending.shift()!();
    }
    await root.whenCommitted();
  };
  const requests = () =>
    scene.operations
      .filter((op) => op.field === "gainFocus")
      .map((op) => scene.nodes.get(op.node)!.fields.id);
  try {
    root.render(screen("Home"));
    await settle();
    scene.operations.length = 0;
    input.observeFocus("first", true);
    // A new title needs a raster, so this commit waits for it.
    root.render(screen("First"));
    await nextTask();
    expect(pending.length).toBeGreaterThan(0);
    for (let press = 0; press < 3; press++) {
      expect(input.dispatch({ key: "right", phase: "down" })).toBe(true);
      input.dispatch({ key: "right", phase: "up" });
    }
    // The target is already committed. A background title raster cannot hold the remote.
    // Physical focus is still reported only by the native focus observer.
    expect(requests()).toEqual(["second"]);
    expect(input.focusedID).toBe("first");
    await settle();
    expect(requests()).toEqual(["second"]);
    for (const label of ["second", "third"]) {
      input.observeFocus(label, true);
      await settle();
    }
    expect(requests()).toEqual(["second", "third", "fourth"]);
    input.observeFocus("fourth", true);
    expect(input.focusedID).toBe("fourth");
  } finally {
    root.unmount();
    input.dispose();
  }
});

it("keeps the visible tab bar navigable while an incoming preferred card waits for a raster", async () => {
  const scene = new RecordingSceneGraph();
  const input = new NativeInput();
  let releaseRaster: (() => void) | undefined;
  const root = createNativeRoot(scene, {
    input,
    viewport: { width: 1920, height: 1080 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 8 }) },
    textRaster: {
      acquire: () =>
        new Promise((resolve) => {
          releaseRaster = () =>
            resolve({
              image: { uri: "fixture:/library-title", width: 120, height: 20, inset: 0 },
              release() {},
            });
        }),
      dispose() {},
    },
  });
  const screen = (loadingCard: boolean) =>
    createElement(
      View,
      { style: { width: 1920, height: 1080 } },
      tile("home", 0, 992),
      tile("live-tv", 480, 992),
      loadingCard &&
        createElement(
          Pressable,
          {
            key: "library",
            nativeID: "library",
            hasTVPreferredFocus: true,
            style: { position: "absolute", left: 0, top: 100, width: 120, height: 40 },
          },
          createElement(Text, { style: { width: 120, height: 20, letterSpacing: 1 } }, "Library"),
        ),
    );
  const requests = () =>
    scene.operations
      .filter((op) => op.field === "gainFocus")
      .map((op) => scene.nodes.get(op.node)?.fields.id);
  try {
    root.render(screen(false));
    await root.whenCommitted();
    input.observeFocus("home", true);
    scene.operations.length = 0;
    input.dispatch({ key: "right", phase: "down" });
    input.dispatch({ key: "right", phase: "up" });
    expect(requests()).toEqual(["live-tv"]);
    input.observeFocus("live-tv", true);
    root.render(screen(true));
    for (let i = 0; !releaseRaster && i < 20; i++) await new Promise((done) => setTimeout(done, 1));
    expect(releaseRaster).toBeDefined();
    const direct = process.env.RNR_TEST_ENGINE === "direct";
    if (direct) {
      expect(requests()).toEqual(["live-tv", "library"]);
      expect([...scene.nodes.values()].some((node) => node.fields.text === "Library")).toBe(true);
      expect(input.focusedID).toBe("live-tv");
    }
    const expected = direct ? ["live-tv", "library", "home"] : ["live-tv", "home"];
    input.dispatch({ key: "left", phase: "down" });
    input.dispatch({ key: "left", phase: "up" });
    expect(requests()).toEqual(expected);
    input.observeFocus("home", true);
    releaseRaster?.();
    await root.whenCommitted();
    // The older, speculative programmatic request cannot reclaim the user's destination.
    expect(requests()).toEqual(expected);
  } finally {
    releaseRaster?.();
    root.unmount();
    input.dispose();
  }
});
