import { createElement, useEffect, type ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import { Animated } from "../animation/legacyAnimated";
import { Pressable, Text } from "./primitives";
import {
  Screen,
  ScreenContainer,
  ScreenStack,
  ScreenStackHeaderConfig,
  ScreenStackItem,
  SearchBar,
  enableFreeze,
  enableScreens,
  executeNativeBackPress,
  freezeEnabled,
  screensEnabled,
  useTransitionProgress,
} from "./screens";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { developmentWarnings } from "../host/degrade.fixture";

const direct = process.env.RNR_TEST_ENGINE === "direct";
const warnings = developmentWarnings();
const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 8 }),
};
const settle = async (root: ReturnType<typeof createNativeRoot>) => {
  for (let index = 0; index < 4; index++) {
    await root.whenCommitted();
    root.flush();
  }
};
async function mount(element: () => ReactNode, options: { requestExit?: () => void } = {}) {
  const scene = new RecordingSceneGraph(),
    input = new NativeInput();
  const root = createNativeRoot(scene, {
    input,
    text,
    viewport: { width: 800, height: 600 },
    ...options,
  });
  root.render(element() as never);
  await settle(root);
  const node = (id: string) => [...scene.nodes.values()].find((entry) => entry.fields.id === id);
  const hiddenAncestor = (id: string) => {
    for (let entry = node(id)?.parent; entry; entry = entry.parent)
      if (entry.fields.visible === false) return true;
    return false;
  };
  const focusable = (id: string) => {
    const field = node(id)?.fields.focusable === true;
    const eligible = input.isTargetEnabled(id);
    // The direct engine keeps descendants' fields when the screen becomes hidden.
    expect(eligible, id).toBe(direct ? field && !hiddenAncestor(id) : field);
    return eligible;
  };
  const expectInitiallyHidden = (id: string) => {
    if (direct) expect(node(id), id).toBeUndefined();
    else {
      expect(node(id), id).toBeDefined();
      expect(hiddenAncestor(id), id).toBe(true);
    }
    expect(focusable(id), id).toBe(false);
  };
  return {
    scene,
    expectInitiallyHidden,
    root,
    node,
    focusable,
    hiddenAncestor,
    rerender: async (next: () => ReactNode) => {
      root.render(next() as never);
      await settle(root);
    },
    dispose() {
      root.unmount();
      input.dispose();
    },
  };
}
const button = (id: string) =>
  createElement(
    Pressable,
    { nativeID: id, style: { width: 100, height: 40 } },
    createElement(Text, {}, id),
  );

it("renders the children of a screen container and its screens", async () => {
  const view = await mount(() =>
    createElement(
      ScreenContainer,
      {},
      createElement(Screen, { activityState: 2 }, button("first")),
      createElement(Screen, { active: 1 }, button("second")),
      createElement(Screen, {}, button("third")),
    ),
  );
  try {
    for (const id of ["first", "second", "third"]) {
      expect(view.node(id), id).toBeDefined();
      expect(view.focusable(id), id).toBe(true);
      expect(view.hiddenAncestor(id), id).toBe(false);
    }
  } finally {
    view.dispose();
  }
});

it("hides an inactive screen, keeps it mounted and takes it out of remote focus", async () => {
  const screens = (active: 0 | 2) => () =>
    createElement(
      ScreenContainer,
      {},
      createElement(
        Screen,
        { nativeID: "below-screen", activityState: active === 2 ? 0 : 2 },
        button("below"),
      ),
      createElement(Screen, { activityState: active }, button("top")),
    );
  const view = await mount(screens(2));
  try {
    expect(view.node("below-screen")?.fields.visible).toBe(false);
    view.expectInitiallyHidden("below");
    expect(view.focusable("top")).toBe(true);
    const top = view.node("top");
    await view.rerender(screens(0));
    expect(view.focusable("below")).toBe(true);
    expect(view.hiddenAncestor("below")).toBe(false);
    expect(view.node("top")).toBe(top);
    expect(view.hiddenAncestor("top")).toBe(true);
    expect(view.focusable("top")).toBe(false);
  } finally {
    view.dispose();
  }
});

it("hides an inactive screen even when it is not enabled for detaching", async () => {
  // React Navigation's tabs and cards pass enabled: false on a TV, and still
  // mark the screens that are not showing.
  const view = await mount(() =>
    createElement(
      ScreenContainer,
      { enabled: false },
      createElement(
        Screen,
        { nativeID: "inactive-screen", enabled: false, activityState: 0 },
        button("inactive"),
      ),
      createElement(Screen, { enabled: false, activityState: 2 }, button("active")),
    ),
  );
  try {
    expect(view.node("inactive-screen")?.fields.visible).toBe(false);
    view.expectInitiallyHidden("inactive");
    expect(view.focusable("active")).toBe(true);
  } finally {
    view.dispose();
  }
});

it("hides a card when its animated activity state falls to zero", async () => {
  // React Navigation's card stack passes an interpolation of the card above's
  // progress: 1 while that card opens, 0 once it covers this one.
  const progress = new Animated.Value(0);
  const state = progress.interpolate({
    inputRange: [0, 0.999, 1],
    outputRange: [1, 1, 0],
    extrapolate: "clamp",
  });
  const view = await mount(() =>
    createElement(
      ScreenContainer,
      {},
      createElement(Screen, { active: state as never }, button("below")),
      createElement(Screen, { activityState: 2 }, button("top")),
    ),
  );
  try {
    expect(view.focusable("below")).toBe(true);
    progress.setValue(1);
    await new Promise((resolve) => setTimeout(resolve, 150));
    await settle(view.root);
    expect(view.hiddenAncestor("below")).toBe(true);
    expect(view.focusable("below")).toBe(false);
    expect(view.focusable("top")).toBe(true);
  } finally {
    view.dispose();
  }
});

it("announces a screen appearing and disappearing", async () => {
  const events: string[] = [];
  const screen = (activityState: 0 | 2) => () =>
    createElement(
      Screen,
      {
        activityState,
        onWillAppear: () => events.push("willAppear"),
        onAppear: () => events.push("appear"),
        onWillDisappear: () => events.push("willDisappear"),
        onDisappear: () => events.push("disappear"),
      },
      button("only"),
    );
  const view = await mount(screen(2));
  try {
    expect(events).toEqual(["willAppear", "appear"]);
    await view.rerender(screen(0));
    expect(events.slice(2)).toEqual(["willDisappear", "disappear"]);
    await view.rerender(screen(2));
    expect(events.slice(4)).toEqual(["willAppear", "appear"]);
  } finally {
    view.dispose();
  }
});

it("keeps screen appearance, retirement and focus eligibility live through callback failures", async () => {
  const events: string[] = [];
  const failure = new Error("screen observer failed");
  const screen = (activityState: 0 | 2) => () =>
    createElement(
      Screen,
      {
        activityState,
        onWillAppear() {
          events.push("will appear");
          if (events.length === 1) throw failure;
        },
        onAppear() {
          events.push("appear");
          if (events.length === 2) return Promise.reject(failure);
        },
        onWillDisappear() {
          events.push("will disappear");
          return Promise.reject(failure);
        },
        onDisappear: () => events.push("disappear"),
      },
      button("observed-screen"),
    );
  const view = await mount(screen(0));
  try {
    expect(view.focusable("observed-screen")).toBe(false);
    expect(events).toEqual([]);
    await view.rerender(screen(2));
    expect(view.focusable("observed-screen")).toBe(true);
    await view.rerender(screen(0));
    expect(view.focusable("observed-screen")).toBe(false);
    await view.rerender(screen(2));
    expect(view.focusable("observed-screen")).toBe(true);
    expect(events).toEqual([
      "will appear",
      "appear",
      "will disappear",
      "disappear",
      "will appear",
      "appear",
    ]);
    expect(warnings.count("C07_SCREEN_CALLBACK")).toBe(1);
  } finally {
    view.dispose();
  }
});

it("shows only the last screen of a stack", async () => {
  const stack = (count: number) => () =>
    createElement(
      ScreenStack,
      {},
      ...Array.from({ length: count }, (_, index) =>
        createElement(
          ScreenStackItem,
          { key: `s${index}`, headerConfig: { title: "ignored" } },
          createElement(ScreenStackHeaderConfig, { title: "ignored" }),
          button(`screen${index}`),
        ),
      ),
    );
  const view = await mount(stack(3));
  try {
    expect(view.focusable("screen2")).toBe(true);
    expect(view.hiddenAncestor("screen2")).toBe(false);
    for (const id of ["screen0", "screen1"]) {
      view.expectInitiallyHidden(id);
    }
    await view.rerender(stack(2));
    expect(view.node("screen2")).toBeUndefined();
    expect(view.hiddenAncestor("screen1")).toBe(false);
    expect(view.focusable("screen1")).toBe(true);
  } finally {
    view.dispose();
  }
});

it("tracks the enable and freeze flags", () => {
  expect(screensEnabled()).toBe(true);
  enableScreens(false);
  expect(screensEnabled()).toBe(false);
  enableScreens();
  expect(screensEnabled()).toBe(true);
  expect(freezeEnabled()).toBe(false);
  enableFreeze();
  expect(freezeEnabled()).toBe(true);
  enableFreeze(false);
});

it("draws nothing for the native search bar and finishes transitions at once", () => {
  expect(SearchBar()).toBeNull();
  expect(useTransitionProgress().closing).toBeDefined();
});

it("leaves the app for a native Back press", async () => {
  const requestExit = vi.fn();
  const view = await mount(() => createElement(Screen, {}, button("x")), { requestExit });
  try {
    executeNativeBackPress();
    expect(requestExit).toHaveBeenCalledTimes(1);
  } finally {
    view.dispose();
  }
});

it("shows a card again as soon as its animated activity state rises, without a parent render", async () => {
  const progress = new Animated.Value(1);
  const state = progress.interpolate({
    inputRange: [0, 0.999, 1],
    outputRange: [1, 1, 0],
    extrapolate: "clamp",
  });
  const view = await mount(() =>
    createElement(
      ScreenContainer,
      {},
      createElement(Screen, { activityState: state as never }, button("below")),
      createElement(Screen, { activityState: 2 }, button("top")),
    ),
  );
  try {
    expect(view.focusable("below")).toBe(false);
    // The card above starts closing: the one below must show at once.
    // The listener asks React for a render; give it a turn to be scheduled.
    const rendered = async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      await settle(view.root);
    };
    progress.setValue(0.5);
    await rendered();
    expect(view.hiddenAncestor("below")).toBe(false);
    expect(view.focusable("below")).toBe(true);
    progress.setValue(1);
    await rendered();
    expect(view.focusable("below")).toBe(false);
  } finally {
    view.dispose();
  }
});

it("keeps a stack's lower screens mounted with their state when screens are pushed and popped", async () => {
  const mounts: string[] = [];
  function Counter({ name }: { name: string }) {
    useEffect(() => {
      mounts.push(`mount ${name}`);
      return () => {
        mounts.push(`unmount ${name}`);
      };
    }, [name]);
    return button(name);
  }
  const stack =
    (...names: string[]) =>
    () =>
      createElement(
        ScreenStack,
        {},
        ...names.map((name) => createElement(Counter, { key: name, name })),
      );
  const view = await mount(stack("s0"));
  try {
    await view.rerender(stack("s0", "s1"));
    expect(view.focusable("s0")).toBe(false);
    expect(view.focusable("s1")).toBe(true);
    await view.rerender(stack("s0"));
    expect(view.focusable("s0")).toBe(true);
    expect(mounts).toEqual(["mount s0", "mount s1", "unmount s1"]);
  } finally {
    view.dispose();
  }
});
