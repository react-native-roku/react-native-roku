import { createElement as h, createRef, useContext, type ElementType } from "react";
import { expect, it, vi } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import { findNodeHandle, type NativeViewHandle } from "./nativeViewHandle";
import { useNativeHost, type NativeHostContextValue } from "./nativeHostContext";
import { View, Text } from "./primitives";
import { ActivityIndicator } from "./activityIndicator";
import { Image, ImageBackground } from "./image";
import { Switch } from "./switch";
import { TextInput } from "./textInput";
import { SafeAreaView } from "./safeArea";
import { UIManager } from "./nativeModules";
import { ScrollView } from "./scrollView";
import { FlatList, type FlatListHandle } from "./flatList";
import { VirtualizedList } from "./virtualizedList";
import { SectionList, type SectionListHandle } from "./sectionList";
import { KeyboardAvoidingView } from "./keyboardAvoidingView";
import { StatusBar } from "./statusBar";

function fixture() {
  const scene = new RecordingSceneGraph(),
    input = new NativeInput(),
    root = createNativeRoot(scene, {
      input,
      viewport: { width: 320, height: 240 },
      text: {
        prepare() {},
        metrics: () => ({ lineHeight: 16, width: (s: string) => s.length * 8 }),
      },
    });
  const settle = async () => {
    for (let i = 0; i < 4; i++) {
      await root.whenCommitted();
      root.flush();
    }
  };
  return { scene, input, root, settle };
}
it.each(
  Object.entries({
    ActivityIndicator,
    Image,
    ImageBackground,
    SafeAreaView,
    Switch,
    Text,
    TextInput,
    View,
  }),
)("%s exposes its mounted focus target and retires its ref", async (name, Component) => {
  const { scene, input, root, settle } = fixture(),
    ref = createRef<NativeViewHandle>();
  let host!: NativeHostContextValue;
  function Probe() {
    host = useNativeHost();
    return null;
  }
  try {
    root.render(
      h(
        View,
        null,
        h(Probe),
        h(
          Component as ElementType,
          {
            ref,
            nativeID: "target",
            source: { uri: "pkg:/icons/example.png" },
            animating: false,
            style: { width: 42, height: 20 },
          },
          name === "Text" ? "example" : undefined,
        ),
      ),
    );
    await settle();
    const live = ref.current!;
    expect(findNodeHandle(live)).toBeGreaterThan(0);
    const request = vi.spyOn(host, "requestFocus");
    live.requestTVFocus();
    expect(request).toHaveBeenCalled();
    expect(input.focusedID).toBeNull();
    if (name === "ImageBackground") {
      live.setNativeProps({ style: { opacity: 0.4 } });
      expect(scene.operations.some((o) => o.field === "opacity" && o.value === 0.4)).toBe(true);
    }
    root.unmount();
    expect(ref.current).toBeNull();
    expect(findNodeHandle(live)).toBeNull();
  } finally {
    if (root.mounted) root.unmount();
    input.dispose();
  }
});

it("looks up real nested view tags and geometry, forwards live field writes and honors retirement", async () => {
  const { root, input, scene, settle } = fixture(),
    parent = createRef<NativeViewHandle>(),
    child = createRef<NativeViewHandle>();
  try {
    root.render(
      h(
        View,
        { ref: parent, nativeID: "outer", style: { width: 100, height: 60, padding: 7 } },
        h(View, {
          ref: child,
          nativeID: "inner",
          focusable: true,
          style: { width: 20, height: 18 },
        }),
      ),
    );
    await settle();
    const outer = findNodeHandle(parent.current)!,
      inner = findNodeHandle(child.current)!;
    const measured = vi.fn(),
      failure = vi.fn(),
      contains = vi.fn();
    UIManager.measure(inner, measured);
    expect(measured).toHaveBeenCalledWith(7, 7, 20, 18, 7, 7);
    measured.mockClear();
    UIManager.measureInWindow(inner, measured);
    expect(measured).toHaveBeenCalledWith(7, 7, 20, 18);
    measured.mockClear();
    UIManager.measureLayout(inner, outer, failure, measured);
    expect(measured).toHaveBeenCalledWith(7, 7, 20, 18);
    measured.mockClear();
    UIManager.measureLayoutRelativeToParent(inner, failure, measured);
    expect(measured).toHaveBeenCalledWith(7, 7, 20, 18);
    expect(failure).not.toHaveBeenCalled();
    UIManager.viewIsDescendantOf(inner, outer, contains);
    expect(contains).toHaveBeenCalledWith([true]);
    UIManager.viewIsDescendantOf(outer, inner, contains);
    expect(contains).toHaveBeenLastCalledWith([false]);
    UIManager.focus(inner);
    UIManager.sendAccessibilityEvent(inner, 8);
    UIManager.updateView(inner, "View", { style: { opacity: 0.4 } });
    expect(scene.operations.some((o) => o.field === "opacity" && o.value === 0.4)).toBe(true);
    expect(input.focusedID).toBeNull();
    expect(UIManager.hasViewManagerConfig("View")).toBe(false);
    expect(UIManager.getConstantsForViewManager("View")).toBeUndefined();
    expect(UIManager.lazilyLoadView("View")).toBeNull();
    expect(UIManager.getDefaultEventTypes()).toEqual([]);
    expect(UIManager.getConstants()).toEqual({});
    const writes = scene.operations.length;
    UIManager.setJSResponder(inner, true);
    UIManager.clearJSResponder();
    UIManager.blur(inner);
    UIManager.sendAccessibilityEvent(inner, 1);
    UIManager.setLayoutAnimationEnabledExperimental(true);
    await new Promise<void>((resolve) =>
      UIManager.configureNextLayoutAnimation({ duration: 0 }, resolve),
    );
    expect(scene.operations.length).toBe(writes);
    for (const name of ["setChildren", "createView", "manageChildren"] as const)
      expect(() => UIManager[name](inner, []), name).toThrow("C03_NATIVE_MANAGER");
    expect(() => UIManager.findSubviewIn(inner, [0, 0], () => {})).toThrow("C03_NATIVE_MANAGER");
    root.unmount();
    UIManager.measureLayout(inner, outer, failure, measured);
    expect(failure).toHaveBeenCalledOnce();
    measured.mockClear();
    UIManager.measure(inner, measured);
    expect(measured).not.toHaveBeenCalled();
  } finally {
    if (root.mounted) root.unmount();
    input.dispose();
  }
});

it("provides independent orientation contexts on nested ScrollViews", async () => {
  const { root, input, settle } = fixture(),
    axes = new Map<string, unknown>();
  function Probe({ id }: { id: string }) {
    axes.set(id, useContext(ScrollView.Context));
    return null;
  }
  try {
    root.render(
      h(
        View,
        null,
        h(Probe, { id: "outside" }),
        h(
          ScrollView,
          { horizontal: true },
          h(Probe, { id: "outer" }),
          h(ScrollView, null, h(Probe, { id: "inner" })),
        ),
      ),
    );
    await settle();
    expect([...axes.values()]).toEqual([null, { horizontal: true }, { horizontal: false }]);
  } finally {
    root.unmount();
    input.dispose();
  }
});

it.each(["FlatList", "VirtualizedList", "SectionList"])(
  "%s delegates scrolling, native identity, writes and indicators to its mounted scroll host",
  async (name) => {
    const { root, scene, input, settle } = fixture(),
      ref = createRef<FlatListHandle & SectionListHandle>();
    const data = Array.from({ length: 40 }, (_, i) => "item" + i);
    const scroll = vi.fn(),
      drag = vi.fn(),
      common = {
        ref,
        nativeID: "list",
        style: { height: 60, width: 240 },
        initialNumToRender: 2,
        windowSize: 2,
        onScroll: scroll,
        onScrollBeginDrag: drag,
        onScrollEndDrag: drag,
        onMomentumScrollBegin: drag,
        onMomentumScrollEnd: drag,
        getItemLayout: (_data: unknown, index: number) => ({
          index,
          length: 20,
          offset: 20 * index,
        }),
        renderItem: ({ item }: { item: string }) =>
          h(View, { nativeID: item, style: { height: 20 } }),
      };
    const element = (items: string[]) =>
      name === "FlatList"
        ? h(FlatList as ElementType, { ...common, data: items })
        : name === "VirtualizedList"
          ? h(VirtualizedList as ElementType, {
              ...common,
              data: items,
              getItem: (v: string[], i: number) => v[i],
              getItemCount: (v: string[]) => v.length,
            })
          : h(SectionList as ElementType, { ...common, sections: [{ data: items }] });
    try {
      root.render(element(data));
      await settle();
      const live = ref.current!;
      const native = live.getNativeScrollRef()!;
      expect(live.getScrollResponder()).toBe(native);
      expect(live.getScrollableNode()).toBe(findNodeHandle(native));
      const flash = vi.spyOn(native, "flashScrollIndicators");
      live.flashScrollIndicators();
      expect(flash).toHaveBeenCalledOnce();
      live.setNativeProps({ style: { opacity: 0.5 } });
      expect(scene.operations.some((o) => o.field === "opacity" && o.value === 0.5)).toBe(true);
      live.recordInteraction();
      if (name === "VirtualizedList") {
        const event = {
          nativeEvent: {
            contentOffset: { x: 0, y: 0 },
            contentSize: { width: 240, height: 800 },
            layoutMeasurement: { width: 240, height: 60 },
          },
        };
        live.unstable_onScroll(event);
        expect(scroll).toHaveBeenCalledWith(event);
        live.unstable_onScrollBeginDrag(event);
        live.unstable_onScrollEndDrag(event);
        live.unstable_onMomentumScrollBegin(event);
        live.unstable_onMomentumScrollEnd(event);
        expect(drag).toHaveBeenCalledTimes(4);
        live.measureLayoutRelativeToContainingList();
        expect(() => live.setState({})).toThrow("C05_LIST_INTERNAL_STATE");
        expect(() => VirtualizedList.getDerivedStateFromProps({}, {})).toThrow(
          "C05_LIST_INTERNAL_STATE",
        );
        expect(live.state.cellsAroundViewport.first).toBe(0);
        expect(live.state.cellsAroundViewport.last).toBeLessThan(data.length);
        expect(VirtualizedList.contextType.Provider).toBeDefined();
      }
      if (name === "SectionList") {
        expect(live.props.sections).toEqual([{ data }]);
        live.scrollToLocation({ sectionIndex: 0, itemIndex: 15, animated: false });
      } else {
        expect(live.getScrollRef()).toBe(native);
        expect(live.hasMore()).toBe(true);
        const scrollToItem = live.scrollToItem;
        scrollToItem({ item: data[14], animated: false });
      }
      await settle();
      expect(scroll.mock.calls.some(([e]) => e.nativeEvent.contentOffset.y > 0)).toBe(true);
      if (name !== "SectionList") {
        live.scrollToOffset({ offset: 0, animated: false });
        await settle();
        live.scrollToIndex({ index: 20, animated: false });
        await settle();
        live.scrollToEnd({ animated: false });
        await settle();
        expect(scroll.mock.calls.at(-1)?.[0].nativeEvent.contentOffset.y).toBeGreaterThan(0);
      }
      root.render(element(["updated"]));
      await settle();
      expect([...scene.nodes.values()].some((n) => n.fields.id === "updated")).toBe(true);
      root.unmount();
      expect(ref.current).toBeNull();
      expect(scene.nodes.size).toBe(1);
    } finally {
      if (root.mounted) root.unmount();
      input.dispose();
    }
  },
);

it("renders KeyboardAvoidingView through ordinary React updates and keeps the full-screen StatusBar inert", async () => {
  const { root, scene, input, settle } = fixture(),
    ref = createRef<NativeViewHandle>();
  try {
    for (const label of ["mount", "update"]) {
      root.render(
        h(
          View,
          null,
          h(KeyboardAvoidingView, { ref, nativeID: "keyboard" }, h(View, { nativeID: label })),
          h(StatusBar, { hidden: label === "mount" }),
        ),
      );
      await settle();
      expect(findNodeHandle(ref.current)).toBeGreaterThan(0);
      expect([...scene.nodes.values()].some((n) => n.fields.id === label)).toBe(true);
    }
    expect((ref.current as unknown as { viewRef: { current: unknown } }).viewRef.current).toBe(
      ref.current,
    );
    root.unmount();
    expect(scene.nodes.size).toBe(1);
    expect(ref.current).toBeNull();
  } finally {
    if (root.mounted) root.unmount();
    input.dispose();
  }
});
