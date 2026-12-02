import { createElement, createRef } from "react";
import { expect, it } from "vitest";
import { RecordingSceneGraph, type RecordedSceneNode } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import {
  KeyboardAvoidingView,
  KeyboardAwareScrollView,
  KeyboardProvider,
} from "./keyboardController";
import { Text } from "./primitives";
import { ScrollView, type ScrollViewHandle, type ScrollViewProps } from "./scrollView";

const text = { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 10 }) };

const nodes = (node: RecordedSceneNode): RecordedSceneNode[] => [
  node,
  ...node.children.flatMap(nodes),
];

it("keeps children and ordinary scrolling available under the keyboard provider", async () => {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, {
    viewport: { width: 800, height: 600 },
    text,
  });
  const ref = createRef<ScrollViewHandle>();
  try {
    root.render(
      createElement(KeyboardProvider, {
        enabled: false,
        children: createElement(
          KeyboardAvoidingView,
          { behavior: "padding", keyboardVerticalOffset: 90 },
          createElement(
            KeyboardAwareScrollView,
            { ref, bottomOffset: 90, horizontal: true },
            createElement(Text, null, "Native form"),
          ),
        ),
      }),
    );
    await root.whenCommitted();
    expect(nodes(scene.root).map((node) => node.fields.text)).toContain("Native form");
    expect(ref.current?.scrollTo).toEqual(expect.any(Function));
  } finally {
    root.unmount();
  }
});

it("passes only regular scroll props to a custom scroll view", async () => {
  // The actual renderer covers default scrolling and refs above. Use a render
  // to confirm that an app-supplied wrapper gets its children and ordinary props.
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, { viewport: { width: 800, height: 600 }, text });
  const seen: ScrollViewProps[] = [];
  const custom = (props: ScrollViewProps) => {
    seen.push(props);
    return createElement(ScrollView, props);
  };
  try {
    root.render(
      createElement(KeyboardAwareScrollView, {
        ScrollViewComponent: custom,
        horizontal: true,
        extraKeyboardSpace: 50,
        enabled: false,
      }),
    );
    await root.whenCommitted();
    expect(seen).toEqual([{ horizontal: true }]);
  } finally {
    root.unmount();
  }
});
