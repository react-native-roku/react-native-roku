import { createElement as h, createRef, Fragment, type ElementType, type ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import { NativeSystemState } from "./NativeSystemState";
import { ActivityIndicator } from "./activityIndicator";
import { FlatList } from "./flatList";
import { KeyboardAvoidingView } from "./keyboardAvoidingView";
import { Modal } from "./modal";
import { useNativeHost, type NativeHostContextValue } from "./nativeHostContext";
import { DrawerLayoutAndroid, ProgressBarAndroid } from "./platformOnly";
import { RefreshControl } from "./refreshControl";
import { SafeAreaView, SafeAreaProvider } from "./safeArea";
import { ScrollView, type ScrollViewHandle } from "./scrollView";
import { SectionList } from "./sectionList";
import { Switch } from "./switch";
import { TVFocusGuideView } from "./tvFocusGuide";
import { TVTextScrollView } from "./tvTextScrollView";
import { View, Pressable, Text, type NativeRemotePressEvent } from "./primitives";
import { VirtualizedList } from "./virtualizedList";

const size = { width: 160, height: 80 };
const fixtures: Array<() => void> = [];
afterEach(() => {
  while (fixtures.length) fixtures.pop()!();
});
function fixture(component: ElementType) {
  const scene = new RecordingSceneGraph(),
    input = new NativeInput();
  const spoken: string[] = [];
  const root = createNativeRoot(scene, {
    input,
    system: new NativeSystemState({ screenReader: true }, (message) => spoken.push(message)),
    viewport: { width: 500, height: 300 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: (s: string) => s.length * 8 }) },
  });
  let host!: NativeHostContextValue;
  function Probe() {
    host = useNativeHost();
    return null;
  }
  fixtures.push(() => {
    root.unmount();
    input.dispose();
  });
  async function settle() {
    await root.whenCommitted();
    root.flush();
    await root.whenCommitted();
  }
  async function render(
    props: Record<string, unknown> = {},
    inside: ReactNode = component === SafeAreaView
      ? h(
          Pressable,
          { nativeID: "child", style: { width: 50, height: 30 } },
          h(Text, null, "Inner"),
        )
      : undefined,
  ) {
    root.render(
      h(
        Fragment,
        null,
        h(Probe),
        h(
          View,
          null,
          h(Text, { nativeID: "caption" }, "Wireless"),
          h(Text, { nativeID: "cast" }, "Casting"),
          h(
            SafeAreaProvider,
            {
              initialMetrics: {
                insets: { top: 5, bottom: 3, left: 0, right: 0 },
                frame: { x: 0, y: 0, width: 500, height: 300 },
              },
            },
            h(component, { nativeID: "subject", style: size, ...props }, inside),
          ),
          h(Pressable, { nativeID: "sibling", style: size }),
        ),
      ),
    );
    for (let i = 0; i < 2; i++) {
      await root.whenCommitted();
      root.flush();
    }
  }
  return {
    scene,
    input,
    spoken,
    settle,
    render,
    p: (id = "subject") => host.placement(id),
    node: (id: string) => [...scene.nodes.values()].find((n) => n.fields.id === id)!,
  };
}

const nativeSemantics = {
  accessibilityRole: "checkbox",
  accessibilityHint: "Toggles audio",
  accessibilityLabel: "Alternate name",
  accessibilityLabelledBy: "caption",
  accessibilityLiveRegion: "polite",
  accessibilityState: { checked: true, busy: false, expanded: true, selected: false },
  accessibilityValue: { min: 1, now: 2, max: 4, text: "two" },
};
const ariaSemantics = {
  role: "radio",
  "aria-label": "Sound",
  "aria-labelledby": "cast",
  "aria-live": "assertive",
  "aria-busy": true,
  "aria-checked": "mixed",
  "aria-expanded": false,
  "aria-selected": true,
  "aria-disabled": true,
  "aria-valuemin": 2,
  "aria-valuemax": 10,
  "aria-valuenow": 6,
  "aria-valuetext": "six",
};
const remotePressHosts: [string, ElementType, Record<string, unknown>?][] = [
  ["View", View],
  ["ScrollView", ScrollView],
  ["FlatList", FlatList, { data: [] }],
  ["SectionList", SectionList, { sections: [] }],
  ["VirtualizedList", VirtualizedList, { data: [], getItem: () => null, getItemCount: () => 0 }],
  ["SafeAreaView", SafeAreaView],
  ["Switch", Switch],
  ["TVFocusGuideView", TVFocusGuideView],
  ["Modal", Modal],
  ["KeyboardAvoidingView", KeyboardAvoidingView],
  ["ActivityIndicator", ActivityIndicator, { animating: false }],
  ["DrawerLayoutAndroid", DrawerLayoutAndroid],
  ["ProgressBarAndroid", ProgressBarAndroid],
];
it("keeps View child identity when remote press callbacks are added or removed", async () => {
  const f = fixture(View);
  const children = ["first", "second"].map((nativeID) =>
    h(Pressable, { key: nativeID, nativeID, style: { width: 40, height: 20 } }),
  );
  await f.render({ focusable: true }, children);
  const tags = children.map((child) => f.p(child.props.nativeID)?.nativeTag);
  expect(tags.every((tag) => typeof tag === "number")).toBe(true);
  await f.render({ focusable: true, onPressIn: () => undefined }, children);
  expect(children.map((child) => f.p(child.props.nativeID)?.nativeTag)).toEqual(tags);
  await f.render({ focusable: true }, children);
  expect(children.map((child) => f.p(child.props.nativeID)?.nativeTag)).toEqual(tags);
});
it.each(remotePressHosts)(
  "%s reports Select edges and cancellation with the host tag",
  async (name, component, props) => {
    const f = fixture(component);
    const events: [string, NativeRemotePressEvent][] = [];
    await f.render({
      ...props,
      focusable: true,
      onPressIn: (event: NativeRemotePressEvent) => events.push(["down", event]),
      onPressOut: (event: NativeRemotePressEvent) => events.push(["up", event]),
    });
    const id =
      name === "Modal"
        ? [...f.scene.nodes.values()].find((node) =>
            String(node.fields.id).startsWith("roku-modal-"),
          )?.fields.id
        : "subject";
    expect(typeof id).toBe("string");
    const target = f.node(String(id));
    const tag = f.p(String(id))?.nativeTag;
    expect(typeof tag).toBe("number");
    f.scene.emit(target, "focusedChild", id);
    await f.settle();
    f.input.dispatch({ key: "select", phase: "down" });
    f.input.dispatch({ key: "select", phase: "up" });
    f.input.dispatch({ key: "select", phase: "down" });
    f.input.cancelPendingInput();
    f.input.dispatch({ key: "select", phase: "up" });
    expect(events.map(([phase]) => phase)).toEqual(["down", "up", "down", "up"]);
    for (const [, event] of events)
      expect(event).toMatchObject({ target: tag, nativeEvent: { target: tag } });
  },
);

it.each([
  ["RefreshControl", RefreshControl, {}],
  ["determinate ProgressBarAndroid", ProgressBarAndroid, { indeterminate: false }],
] as const)(
  "%s has no press surface when it does not draw a host",
  async (_name, component, props) => {
    const f = fixture(component);
    const pressed = vi.fn();
    await f.render({ ...props, focusable: true, onPressIn: pressed, onPressOut: pressed });
    expect(f.p()).toBeUndefined();
    f.input.observeFocus("sibling", true);
    f.input.dispatch({ key: "select", phase: "down" });
    f.input.dispatch({ key: "select", phase: "up" });
    expect(pressed).not.toHaveBeenCalled();
  },
);

for (const [name, component] of [
  ["SafeAreaView", SafeAreaView],
  ["Switch", Switch],
  ["TVTextScrollView", TVTextScrollView],
] as const) {
  it(name + " publishes RN and ARIA names, roles, relationships, states and values", async () => {
    const f = fixture(component);
    await f.render({ ...nativeSemantics, value: true });
    expect(f.p()?.accessibility).toMatchObject({
      role: "checkbox",
      hint: "Toggles audio",
      labelledBy: ["caption"],
      live: "polite",
      state: { busy: false, checked: true, expanded: true, selected: false },
      value: { min: 1, now: 2, max: 4, text: "two" },
    });
    expect(f.p()?.accessibilityLabel).toBe("Wireless");
    await f.render({ ...nativeSemantics, ...ariaSemantics, value: false });
    expect(f.p()?.accessibility).toMatchObject({
      role: "radio",
      label: "Casting",
      labelledBy: ["cast"],
      live: "assertive",
      state: { busy: true, checked: "mixed", expanded: false, selected: true, disabled: true },
      value: { min: 2, max: 10, now: 6, text: "six" },
    });
    await f.render({ accessibilityLabel: "Only RN name" });
    expect(f.p()?.accessibilityLabel).toBe("Only RN name");
    await f.render({ "aria-label": "Sound" });
    expect(f.p()?.accessibilityLabel).toBe("Sound");
  });
  it(
    name +
      " hides inaccessible controls, isolates modal scopes and excludes remote-pointer targets",
    async () => {
      const f = fixture(component);
      for (const props of [
        { accessibilityElementsHidden: true },
        { "aria-hidden": true },
        { importantForAccessibility: "no-hide-descendants" },
        { accessible: false },
      ]) {
        await f.render(props);
        expect(f.p()?.accessibilityHidden).toBe(true);
      }
      for (const props of [{ accessibilityViewIsModal: true }, { "aria-modal": true }]) {
        await f.render(props);
        expect(f.p()?.accessibility?.modal).toBe(true);
        expect(f.p("sibling")?.accessibilityHidden).toBe(true);
      }
      await f.render({ pointerEvents: "none", focusable: false });
      expect(f.p()?.pointerEvents).toBe("none");
      expect(f.p()?.focusable).toBe(false);
      await f.render({ focusable: true });
      expect(f.p()?.focusable).toBe(true);
      expect(f.p("sibling")?.accessibilityHidden).toBe(false);
    },
  );
  it(
    name + " reports layout, preserves identity, and delivers capture before bubble on focus/blur",
    async () => {
      const f = fixture(component),
        events: string[] = [],
        layout = vi.fn();
      await f.render({
        nativeID: "changed",
        testID: "audit-control",
        onLayout: layout,
        onFocusCapture: () => events.push("focusCapture"),
        onFocus: () => events.push("focus"),
        onBlurCapture: () => events.push("blurCapture"),
        onBlur: () => events.push("blur"),
      });
      expect(f.node("changed").fields.id).toBe("changed");
      expect(f.p("changed")?.node?.props.layout?.testID).toBe("audit-control");
      expect(layout).toHaveBeenCalledWith(
        expect.objectContaining({
          nativeEvent: expect.objectContaining({ layout: expect.objectContaining(size) }),
        }),
      );
      const target = component === SafeAreaView ? "child" : "changed";
      f.scene.emit(f.node(target), "focusedChild", target);
      f.scene.emit(f.node(target), "focusedChild", "");
      expect(events).toEqual(["focusCapture", "focus", "blurCapture", "blur"]);
    },
  );
}
it("SafeAreaView forwards all four directional native tags and retains inset padding", async () => {
  const f = fixture(SafeAreaView);
  await f.render({ nextFocusUp: 18, nextFocusRight: 20, nextFocusDown: 22, nextFocusLeft: 24 });
  expect(f.p()?.focusTargets).toEqual({ up: 18, right: 20, down: 22, left: 24 });
  expect(f.p("child")?.local.y).toBe(5);
});
it("Switch sends press phases once and ignores authored children, clipping and obsolete iOS color props", async () => {
  const f = fixture(Switch),
    presses: string[] = [];
  await f.render({
    value: false,
    onPressIn: () => presses.push("in"),
    onPressOut: () => presses.push("out"),
    onValueChange: () => presses.push("change"),
  });
  const surface = () =>
    [...f.scene.nodes.values()]
      .filter((n) => n.type === "rectangle")
      .slice(-2)
      .map((n) => n.fields.color);
  const off = surface();
  f.scene.emit(f.node("subject"), "focusedChild", "subject");
  f.input.dispatch({ key: "select", phase: "down" });
  f.input.dispatch({ key: "select", phase: "up" });
  expect(presses).toEqual(["in", "out", "change"]);
  for (const value of [false, true]) {
    await f.render({ value });
    const expected = surface();
    await f.render(
      {
        value,
        removeClippedSubviews: true,
        onTintColor: "red",
        tintColor: "red",
        thumbTintColor: "red",
      },
      h(Text, null, "extraneous"),
    );
    expect(surface()).toEqual(expected);
    expect([...f.scene.nodes.values()].some((n) => n.fields.text === "extraneous")).toBe(false);
  }
  expect(surface()).not.toEqual(off);
});

it("TVTextScrollView keeps its remote target's identity, directions and press phases, even when isTVSelectable is false", async () => {
  const f = fixture(TVTextScrollView),
    events: string[] = [];
  await f.render({
    isTVSelectable: false,
    hasTVPreferredFocus: true,
    nextFocusUp: 7,
    nextFocusDown: 8,
    nextFocusRight: 9,
    nextFocusLeft: 10,
    onPressIn: () => events.push("in"),
    onPressOut: () => events.push("out"),
  });
  expect(f.node("subject").fields.focusable).toBe(true);
  expect(f.node("subject").fields.gainFocus).toBe(true);
  expect(f.p()?.focusTargets).toEqual({ up: 7, down: 8, right: 9, left: 10 });
  f.scene.emit(f.node("subject"), "focusedChild", "subject");
  f.input.dispatch({ key: "select", phase: "down" });
  f.input.dispatch({ key: "select", phase: "up" });
  expect(events).toEqual(["in", "out"]);
});

it.each([false, true])(
  "TVTextScrollView keeps scroll props on its inner viewport (horizontal %s)",
  async (horizontal) => {
    const f = fixture(TVTextScrollView),
      ref = createRef<ScrollViewHandle>(),
      end = vi.fn(),
      sizeChanged = vi.fn();
    const offsets: number[] = [];
    const axis = horizontal ? "x" : "y";
    const dimensions = horizontal ? { height: 35, width: 280 } : { width: 35, height: 280 };
    const props = {
      horizontal,
      ref,
      scrollEnabled: true,
      scrollEventThrottle: 60000,
      onScrollAnimationEnd: end,
      onContentSizeChange: sizeChanged,
      onScroll: ({ nativeEvent }: { nativeEvent: { contentOffset: { x: number; y: number } } }) =>
        offsets.push(nativeEvent.contentOffset[axis]),
      contentContainerStyle: { backgroundColor: "#223344" },
      maintainVisibleContentPosition: { minIndexForVisible: 0 },
      removeClippedSubviews: true,
      refreshControl: h(Text, null, "refresh-placeholder"),
    };
    const row = h(
      View,
      { key: "row", nativeID: "row", style: dimensions },
      h(Text, null, "Row"),
      h(View, {
        nativeID: "far",
        style: {
          position: "absolute",
          left: horizontal ? 256 : 0,
          top: horizontal ? 0 : 256,
          width: 10,
          height: 10,
        },
      }),
    );
    await f.render(props, row);
    const colors = () => [...f.scene.nodes.values()].map((n) => n.fields.color);
    expect(sizeChanged).toHaveBeenCalled();
    expect(
      horizontal ? sizeChanged.mock.lastCall![0] : sizeChanged.mock.lastCall![1],
    ).toBeGreaterThanOrEqual(280);
    expect(colors()).toContain("0x223344FF");
    expect(colors()).toContain("0xFFFFFF88");
    expect([...f.scene.nodes.values()].some((n) => n.fields.text === "Row")).toBe(true);
    expect([...f.scene.nodes.values()].some((n) => n.fields.text === "refresh-placeholder")).toBe(
      false,
    );
    for (const offset of [18, 36]) {
      ref.current!.scrollTo({ [axis]: offset, animated: false });
      await f.settle();
      expect(offsets.at(-1)).toBe(offset);
    }
    const before = f.p("row")!.global[axis];
    const spacer = h(View, { key: "prepend", style: { height: 24, width: 24 } });
    await f.render(
      { ...props, showsVerticalScrollIndicator: false, showsHorizontalScrollIndicator: false },
      [spacer, row],
    );
    expect(colors()).not.toContain("0xFFFFFF88");
    expect(f.p("row")!.global[axis]).toBe(before + 24);
    expect(offsets.at(-1)).toBe(36);
    ref.current!.scrollTo({ [axis]: 72, animated: true });
    const deadline = Date.now() + 2000;
    while (offsets.at(-1) !== 72 && Date.now() < deadline) {
      await new Promise((done) => setTimeout(done, 12));
      await f.settle();
    }
    expect(offsets.at(-1)).toBe(72);
    expect(end).not.toHaveBeenCalled();
    expect(f.p("far")).toBeDefined();
    expect(f.node("far").fields.id).toBe("far");
  },
);
