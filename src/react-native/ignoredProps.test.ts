import { createElement as h, type ReactElement } from "react";
import { expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { FlatList } from "./flatList";
import { Image, ImageBackground } from "./image";
import { NativeInput } from "./NativeInput";
import { Pressable, Text, View } from "./primitives";
import { ScrollView } from "./scrollView";
import { TextInput } from "./textInput";

const warnings = developmentWarnings();
const style = { width: 200, height: 100 };

async function renderTwice(element: () => ReactElement) {
  const root = createNativeRoot(new RecordingSceneGraph(), {
    viewport: { width: 640, height: 360 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 30 }) },
  });
  try {
    for (let pass = 0; pass < 2; pass++) {
      root.render(element());
      await root.whenCommitted();
    }
  } finally {
    root.unmount();
  }
}

const scroll = {
  stickyHeaderIndices: [0],
  contentOffset: { x: 0, y: 12 },
  pagingEnabled: true,
  maintainVisibleContentPosition: { minIndexForVisible: 0 },
};
const shadows = {
  boxShadow: [{ offsetX: 2, offsetY: 1 }],
  elevation: 4,
  shadowColor: "black",
  shadowOpacity: 0.3,
  shadowOffset: { width: 0, height: 2 },
  shadowRadius: 3,
};
const text = { adjustsFontSizeToFit: true };
const image = { capInsets: { left: 1 }, blurRadius: 2, srcSet: "pkg:/asset.png 1x" };
const source = { uri: "pkg:/asset.png" };

function screen() {
  return h(
    ScrollView,
    { style, ...scroll },
    h(View, { style: [style, shadows] }),
    h(Text, { style: shadows, ...text }, "Title"),
    h(Image, { source, style, ...image }),
  );
}

it("names each ignored prop or style once across components and renders", async () => {
  await renderTwice(screen);
  const names = Object.keys({ ...scroll, ...shadows, ...text, ...image });
  const messages = warnings.all().filter((message) => message.startsWith("C03_IGNORED_PROP "));
  expect(messages).toHaveLength(names.length);
  for (const name of names) {
    const matches = messages.filter((message) => message.includes(name + " on Roku. "));
    expect(matches, name).toHaveLength(1);
    expect(matches[0].split(" on Roku. ")[1].length).toBeGreaterThan(10);
  }
});

it("skips false, empty, zero, overridden, touch and platform settings", async () => {
  const off = {
    pagingEnabled: false,
    stickyHeaderIndices: [],
    contentOffset: { x: 0, y: 0 },
    maintainVisibleContentPosition: null,
    onTouchStart() {},
    bounces: true,
  };
  const plain = {
    boxShadow: [],
    elevation: 0,
    shadowOpacity: 0,
    shadowRadius: 0,
    shadowColor: "transparent",
    shadowOffset: { width: 0, height: 0 },
  };
  await renderTwice(() =>
    h(
      ScrollView,
      { ...off, style },
      h(View, { style: [shadows, plain] }),
      h(Text, { ...{ adjustsFontSizeToFit: false }, style }, "Title"),
      h(Image, { ...{ capInsets: { left: 0 } }, style, source, blurRadius: 0, srcSet: "" }),
    ),
  );
  expect(warnings.count("C03_IGNORED_PROP")).toBe(0);
});

it("explains ignored ScrollView refs without publishing a wrong handle", async () => {
  const scrollViewRef = vi.fn();
  const innerViewRef = { current: null };
  const props = { style, scrollViewRef, innerViewRef };
  const empty = { style, scrollViewRef: null, innerViewRef: null };
  await renderTwice(() => h(ScrollView, empty));
  expect(warnings.count("C03_IGNORED_PROP")).toBe(0);
  await renderTwice(() => h(ScrollView, props, h(View, { style })));
  expect(scrollViewRef).not.toHaveBeenCalled();
  expect(innerViewRef.current).toBeNull();
  expect(warnings.count("C03_IGNORED_PROP")).toBe(2);
  expect(warnings.all()).toContainEqual(expect.stringContaining("Use ref on ScrollView"));
  expect(warnings.all()).toContainEqual(expect.stringContaining("View around the content"));
});

it("explains missing text measurements without inventing layout events", async () => {
  const onTextLayout = vi.fn();
  const onContentSizeChange = vi.fn();
  const input = { style, value: "First line", onContentSizeChange };
  await renderTwice(() => h(TextInput, input));
  expect(warnings.count("C03_IGNORED_PROP")).toBe(0);
  await renderTwice(() =>
    h(
      View,
      null,
      h(Text, { style, ...{ onTextLayout } }, "Heading"),
      h(TextInput, { ...input, multiline: true }),
    ),
  );
  expect(onTextLayout).not.toHaveBeenCalled();
  expect(onContentSizeChange).not.toHaveBeenCalled();
  expect(warnings.count("C03_IGNORED_PROP")).toBe(2);
  expect(warnings.all()).toContainEqual(expect.stringContaining("Text ignores onTextLayout"));
  expect(warnings.all()).toContainEqual(
    expect.stringContaining("TextInput ignores onContentSizeChange"),
  );
  expect(warnings.all().join(" ")).not.toContain("First line");
});

it("warns about dropped Image children but keeps ImageBackground overlays", async () => {
  await renderTwice(() => h(Image, { style, source }, false, null, []));
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, {
    viewport: { width: 640, height: 360 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 30 }) },
  });
  try {
    root.render(h(ImageBackground, { style, source }, h(Text, null, "Caption")));
    await root.whenCommitted();
    expect([...scene.nodes.values()].some((node) => node.fields.text === "Caption")).toBe(true);
    expect(warnings.count("C03_IGNORED_PROP")).toBe(0);
  } finally {
    root.unmount();
  }
  await renderTwice(() => h(Image, { style, source }, h(Text, null, "Caption")));
  expect(warnings.count("C03_IGNORED_PROP")).toBe(1);
  expect(warnings.all()).toContainEqual(expect.stringContaining("Image ignores children"));
});

it("warns only for visible text decorations after the style array is flattened", async () => {
  const line = { textDecorationLine: "underline" };
  await renderTwice(() =>
    h(
      View,
      null,
      h(Text, { style: [line, { textDecorationLine: "none" }] }, "Plain"),
      h(Text, { style: [line, { textDecorationColor: "transparent" }] }, "Hidden line"),
      h(Text, { style: [line, { color: "#0000" }] }, "Hidden text"),
      h(Text, { style: line }, ""),
      h(Text, { style: { textDecorationStyle: "dotted", verticalAlign: "middle" } }, "Plain"),
    ),
  );
  expect(warnings.count("C03_IGNORED_PROP")).toBe(0);
  await renderTwice(() =>
    h(
      View,
      null,
      h(Text, { style: line }, "Link"),
      h(Text, { style: { textDecorationLine: "line-through" } }, "Old price"),
    ),
  );
  expect(warnings.count("C03_IGNORED_PROP")).toBe(1);
  expect(warnings.all()).toContainEqual(
    expect.stringContaining("Text ignores style.textDecorationLine"),
  );
});

it("skips shadow geometry when the final opacity or color turns the shadow off", async () => {
  const layer = {
    shadowRadius: 4,
    shadowColor: "black",
    shadowOffset: { width: 2, height: 3 },
  };
  await renderTwice(() =>
    h(
      View,
      { style: layer },
      h(View, { style: [layer, { shadowOpacity: 1 }, { shadowOpacity: 0 }] }),
      h(View, { style: [layer, { shadowOpacity: 1, shadowColor: "#fff0" }] }),
      h(View, { style: { boxShadow: [{ color: "rgba(0, 0, 0, 0)", offsetX: 2 }] } }),
    ),
  );
  expect(warnings.count("C03_IGNORED_PROP")).toBe(0);
  await renderTwice(() => h(View, { style: [layer, { elevation: 2, shadowOpacity: 0 }] }));
  expect(warnings.count("C03_IGNORED_PROP")).toBe(2);
  expect(warnings.all()).toContainEqual(expect.stringContaining("style.elevation"));
  expect(warnings.all()).toContainEqual(expect.stringContaining("style.shadowColor"));
});

it("reserves the boxShadow warning for the first visible layer in a string", async () => {
  const show = (boxShadow: string) => renderTwice(() => h(View, { style: { boxShadow } }));
  await show("0px 2px 4px transparent");
  await show("transparent 1px 1px, 2px 2px rgba(1, 2, 3, 0), inset 1px 0 #0000");
  expect(warnings.count("C03_IGNORED_PROP")).toBe(0);
  await show("0px 2px 4px transparent, 1px 2px rgba(0, 0, 0, 0.3)");
  expect(warnings.count("C03_IGNORED_PROP")).toBe(1);
  await show("1px 2px");
  expect(warnings.count("C03_IGNORED_PROP")).toBe(1);
});

it("warns when a focus style first requests a visible outline", async () => {
  const input = new NativeInput();
  const root = createNativeRoot(new RecordingSceneGraph(), {
    input,
    viewport: { width: 640, height: 360 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 30 }) },
  });
  try {
    root.render(
      h(
        View,
        { style: { outlineWidth: 2, outlineColor: "#0000" } },
        h(Pressable, {
          nativeID: "card",
          focusable: true,
          onPress() {},
          style: ({ focused }) => [style, { outlineColor: "red", outlineWidth: focused ? 2 : 0 }],
        }),
      ),
    );
    await root.whenCommitted();
    expect(warnings.count("C03_IGNORED_PROP")).toBe(0);
    for (const focused of [true, false, true]) {
      input.observeFocus("card", focused);
      await root.whenCommitted();
    }
    expect(warnings.count("C03_IGNORED_PROP")).toBe(1);
    expect(warnings.all()).toContainEqual(
      expect.stringContaining("Pressable ignores style.outlineWidth"),
    );
    expect(warnings.all()).toContainEqual(expect.stringContaining("borderColor"));
  } finally {
    root.unmount();
    input.dispose();
  }
});

it("leaves FlatList's own anchor handling and internal scroll props alone", async () => {
  await renderTwice(() =>
    h(FlatList, {
      data: [],
      style,
      maintainVisibleContentPosition: { minIndexForVisible: 0 },
      renderItem: () => h(View),
    }),
  );
  expect(warnings.count("C03_IGNORED_PROP")).toBe(0);
});

it("stays silent in production", async () => {
  vi.stubGlobal("__DEV__", false);
  await renderTwice(screen);
  expect(warnings.all()).toEqual([]);
});
