import { Component, createElement, createRef } from "react";
import { expect, it } from "vitest";
import { RecordingSceneGraph } from "../../testing/RecordingSceneGraph";
import { createNativeRoot } from "../createNativeRoot";
import { findNodeHandle, type NativeViewHandle } from "../nativeViewHandle";
import { NativeInput } from "../NativeInput";
import { Pressable } from "../primitives";
import { PressabilityDebugView } from "./PressabilityDebug";
import { customDirectEventTypes } from "./ReactNativeViewConfigRegistry";
import ReactFabric, { findHostInstance_DEPRECATED } from "./ReactFabric";
import { getInternalInstanceHandleFromPublicInstance as handle } from "./ReactFabricPublicInstance";

it("accepts direct event declarations without adding touch targets", () => {
  customDirectEventTypes.topTap = { registrationName: "onTap" };
  expect(customDirectEventTypes.topTap.registrationName).toBe("onTap");
  delete customDirectEventTypes.topTap;
  expect(PressabilityDebugView()).toBeNull();
});

it("reads both public Fabric handle spellings and leaves a missing handle absent", () => {
  expect(handle({ _internalInstanceHandle: 1, __internalInstanceHandle: 2 })).toBe(1);
  expect(handle({ __internalInstanceHandle: 2 })).toBe(2);
  expect(handle(null)).toBeUndefined();
});

it("resolves a class wrapper to its mounted child and retires the tag on unmount", async () => {
  const view = createRef<NativeViewHandle>();
  class Wrapper extends Component {
    render() {
      return createElement(Pressable, { ref: view, nativeID: "button" });
    }
  }
  const wrapper = createRef<Wrapper>();
  const input = new NativeInput();
  const root = createNativeRoot(new RecordingSceneGraph(), {
    input,
    viewport: { width: 640, height: 360 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: (s: string) => s.length * 8 }) },
  });
  let mounted;
  try {
    root.render(createElement(Wrapper, { ref: wrapper }));
    await root.whenCommitted();
    mounted = wrapper.current;
    expect(findNodeHandle(mounted)).toBeGreaterThan(0);
    expect(findNodeHandle(mounted)).toBe(findNodeHandle(view.current));
    expect(ReactFabric.findHostInstance_DEPRECATED(mounted)).toBe(view.current);
    expect(handle(view.current)).toBeUndefined();
    expect(findHostInstance_DEPRECATED(null)).toBeNull();
  } finally {
    root.unmount();
    input.dispose();
  }
  expect(findHostInstance_DEPRECATED(mounted)).toBeNull();
});
