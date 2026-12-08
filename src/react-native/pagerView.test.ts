import { createElement, createRef } from "react";
import { describe, expect, it } from "vitest";
import { createNativeRoot } from "./createNativeRoot";
import PagerView, { usePagerView, type PagerViewRef } from "./pagerView";
import { Text, View } from "./primitives";
import { RecordingSceneGraph, type RecordedSceneNode } from "../testing/RecordingSceneGraph";
import { developmentWarnings } from "../host/degrade.fixture";

const warnings = developmentWarnings();
const text = { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 10 }) };
const all = (node: RecordedSceneNode): RecordedSceneNode[] => [node, ...node.children.flatMap(all)];
async function mount(element: unknown) {
  const scene = new RecordingSceneGraph(),
    root = createNativeRoot(scene, {
      strictMode: false,
      viewport: { width: 800, height: 600 },
      text,
    });
  root.render(element as never);
  await root.whenCommitted();
  const shown = () =>
    all(scene.root)
      .map((node) => node.fields.text)
      .filter((value): value is string => typeof value === "string");
  const update = async (next: unknown) => {
    root.render(next as never);
    await root.whenCommitted();
  };
  return { root, shown, update };
}
const pages = (...labels: string[]) =>
  labels.map((label) => createElement(View, { key: label }, createElement(Text, null, label)));

describe("react-native-pager-view", () => {
  it("keeps selected pages and idle notifications live through callback faults", async () => {
    const ref = createRef<PagerViewRef>();
    const calls: string[] = [];
    const failure = new Error("page observer failed");
    const element = createElement(
      PagerView,
      {
        ref,
        onPageScroll({ nativeEvent }) {
          calls.push("scroll " + nativeEvent.position);
          if (nativeEvent.position === 1) throw failure;
        },
        onPageSelected({ nativeEvent }) {
          calls.push("selected " + nativeEvent.position);
          if (nativeEvent.position === 1) return Promise.reject(failure);
        },
        onPageScrollStateChanged({ nativeEvent }) {
          calls.push(nativeEvent.pageScrollState);
        },
      },
      ...pages("first", "second"),
    );
    const { shown, root } = await mount(element);
    try {
      root.runSync(() => ref.current!.setPage(1));
      await root.whenCommitted();
      expect(shown()).toEqual(["second"]);
      root.runSync(() => ref.current!.setPageWithoutAnimation(0));
      await root.whenCommitted();
      expect(shown()).toEqual(["first"]);
      expect(calls).toEqual(["scroll 1", "selected 1", "idle", "scroll 0", "selected 0", "idle"]);
      expect(warnings.count("C05_PAGER_CALLBACK")).toBe(1);
    } finally {
      root.unmount();
    }
  });

  it("draws only the initial page and moves with setPage and setPageWithoutAnimation", async () => {
    const ref = createRef<PagerViewRef>(),
      selected: number[] = [],
      states: string[] = [];
    const element = createElement(
      PagerView,
      {
        ref,
        initialPage: 1,
        style: { flex: 1 },
        onPageSelected: (event) => selected.push(event.nativeEvent.position),
        onPageScrollStateChanged: (event) => states.push(event.nativeEvent.pageScrollState),
      },
      ...pages("one", "two", "three"),
    );
    const { shown, root } = await mount(element);
    expect(shown()).toEqual(["two"]);
    expect(selected).toEqual([]);
    root.runSync(() => ref.current!.setPage(2));
    root.flush();
    expect(shown()).toEqual(["three"]);
    root.runSync(() => ref.current!.setPageWithoutAnimation(0));
    root.flush();
    expect(shown()).toEqual(["one"]);
    expect(selected).toEqual([2, 0]);
    expect(states).toEqual(["idle", "idle"]);
    root.runSync(() => ref.current!.setPage(0));
    expect(selected).toEqual([2, 0]);
    root.runSync(() => ref.current!.setPage(99));
    root.flush();
    expect(shown()).toEqual(["three"]);
    root.unmount();
  });
  it("clamps the initial page and follows a shrinking list of pages", async () => {
    const { shown, update, root } = await mount(
      createElement(PagerView, { initialPage: 9 }, ...pages("a", "b")),
    );
    expect(shown()).toEqual(["b"]);
    await update(createElement(PagerView, { initialPage: 9 }, ...pages("a")));
    expect(shown()).toEqual(["a"]);
    await update(createElement(PagerView, null));
    expect(shown()).toEqual([]);
    root.unmount();
  });
  it("usePagerView gives the demo state and the paged view", async () => {
    let controls: ReturnType<typeof usePagerView> | undefined;
    function Screen() {
      controls = usePagerView({ pagesAmount: 3 });
      const { PagerView: Pager } = controls;
      return createElement(
        Pager,
        {
          ref: controls.ref,
          onPageSelected: controls.onPageSelected as never,
          onPageScroll: controls.onPageScroll as never,
          onPageScrollStateChanged: controls.onPageScrollStateChanged,
        },
        ...controls.pages.map((page) => createElement(Text, { key: page }, `page ${page}`)),
      );
    }
    const { shown, root } = await mount(createElement(Screen));
    expect(controls!.pages).toEqual([0, 1, 2]);
    expect(shown()).toEqual(["page 0"]);
    root.runSync(() => controls!.setPage(1));
    root.flush();
    expect(controls!.activePage).toBe(1);
    expect(shown()).toEqual(["page 1"]);
    expect(controls!.progress).toEqual({ position: 1, offset: 0 });
    expect(typeof controls!.AnimatedPagerView).toBe("object");
    root.unmount();
  });
});
