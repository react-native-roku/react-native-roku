import { createElement, createRef, forwardRef, useImperativeHandle, useRef } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { resetDevWarnings } from "../react-native/devWarning";
import { registeredNativeComponents } from "../react-native/nativeComponentFallback";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { NativeInput } from "../react-native/NativeInput";
import { NativeComponentRegistry, codegenNativeComponent } from "../react-native/nativeRegistry";
import { requireNativeComponent } from "../react-native/nativeModules";
import { findNodeHandle, type NativeViewHandle } from "../react-native/nativeViewHandle";
import { View } from "../react-native/primitives";
import * as privateCodegen from "../react-native/privateImports/codegenNativeComponent";
import * as privateRegistry from "../react-native/privateImports/NativeComponentRegistry";
import * as privateRequire from "../react-native/privateImports/requireNativeComponent";
import { RokuHostError } from "../scene/sceneGraph.types";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import {
  registerNativeComponent,
  registerNativeModule,
  type RokuNativeComponentFactory,
  type RokuPlatform,
  type RokuViewHandle,
} from "./nativeModuleRegistry";

const dev = globalThis as { __DEV__?: boolean };
let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  resetDevWarnings();
  dev.__DEV__ = true;
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  delete dev.__DEV__;
  warn.mockRestore();
});

const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 8 }),
};

/** The component of a library whose factory is kept, to see what the platform gave it. */
function libraryComponent() {
  const seen: { platform?: RokuPlatform; root?: { current: unknown } } = {};
  const factory = vi.fn<RokuNativeComponentFactory>((platform) => {
    seen.platform = platform;
    return forwardRef<
      RokuViewHandle & { ping(): string },
      { label?: string; onChange?: (event: { nativeEvent: { value: number } }) => void }
    >((props, ref) => {
      const root = useRef<unknown>(null);
      seen.root = root;
      useImperativeHandle(ref, () => platform.viewHandle(root, { ping: () => props.label ?? "" }), [
        props.label,
      ]);
      return createElement(View, {
        ref: root as never,
        nativeID: "library-view",
        onLayout: () => props.onChange?.({ nativeEvent: { value: 1 } }),
      });
    });
  });
  return { factory, seen };
}

it("leaves lookups of unregistered names exactly as they were", () => {
  // Nothing has registered yet, so the lookup hook is not even installed.
  expect(registeredNativeComponents.find).toBeUndefined();
  for (const component of [
    requireNativeComponent("RCTNobodyRegistered"),
    codegenNativeComponent("RCTNobodyRegistered"),
    NativeComponentRegistry.get("RCTNobodyRegistered"),
  ])
    expect(component.displayName).toBe("RCTNobodyRegistered");
  expect(warn).not.toHaveBeenCalled();
});

it("builds a registered component once, at the first lookup, and gives every lookup that component", () => {
  const { factory, seen } = libraryComponent();
  registerNativeComponent("RCTLibraryView", factory);
  expect(factory).not.toHaveBeenCalled();
  const first = requireNativeComponent("RCTLibraryView");
  expect(factory).toHaveBeenCalledTimes(1);
  expect(factory.mock.calls[0]![0]).toBe(seen.platform);
  expect(seen.platform!.viewHandle).toBeTypeOf("function");
  expect(seen.platform!.storage).toBeTypeOf("function");
  expect(first.displayName).not.toBe("RCTLibraryView");
  expect(codegenNativeComponent("RCTLibraryView")).toBe(first);
  expect(NativeComponentRegistry.get("RCTLibraryView", () => ({}))).toBe(first);
  expect(NativeComponentRegistry.getWithFallback_DEPRECATED("RCTLibraryView")).toBe(first);
  expect(privateRequire.default("RCTLibraryView")).toBe(first);
  expect(privateCodegen.default("RCTLibraryView")).toBe(first);
  expect(privateRegistry.get("RCTLibraryView")).toBe(first);
  expect(privateRegistry.default.get("RCTLibraryView")).toBe(first);
  expect(factory).toHaveBeenCalledTimes(1);
  expect(warn).not.toHaveBeenCalled();
});

it("builds the component on the first lookup through any one path", () => {
  const lookups = {
    requireNativeComponent: (name: string) => requireNativeComponent(name),
    codegenNativeComponent: (name: string) => codegenNativeComponent(name),
    registryGet: (name: string) => NativeComponentRegistry.get(name),
    privateRequire: (name: string) => privateRequire.default(name),
    privateCodegen: (name: string) => privateCodegen.default(name),
    privateRegistry: (name: string) => privateRegistry.get(name),
  };
  for (const [path, lookup] of Object.entries(lookups)) {
    const name = `RCTFirstBy${path}`;
    const component = () => null;
    const factory = vi.fn(() => component);
    registerNativeComponent(name, factory);
    expect(lookup(name)).toBe(component);
    expect(lookup(name)).toBe(component);
    expect(factory).toHaveBeenCalledTimes(1);
  }
});

it("keeps unregistered names on the fallback once a component is registered", () => {
  registerNativeComponent("RCTSomethingElse", () => () => null);
  for (const component of [
    requireNativeComponent("RCTStillUnknown"),
    codegenNativeComponent("RCTStillUnknown"),
    NativeComponentRegistry.get("RCTStillUnknown"),
  ])
    expect(component.displayName).toBe("RCTStillUnknown");
});

it("refuses a second registration of a name, but lets a module share the name", () => {
  const factory = () => () => null;
  registerNativeComponent("RCTRegisteredTwice", factory);
  let failure: unknown;
  try {
    registerNativeComponent("RCTRegisteredTwice", factory);
  } catch (error) {
    failure = error;
  }
  expect(failure).toBeInstanceOf(RokuHostError);
  expect((failure as RokuHostError).code).toBe("C03_NATIVE_REGISTRY");
  expect((failure as Error).message).toContain("RCTRegisteredTwice");
  expect(() => registerNativeModule("RCTRegisteredTwice", () => ({}))).not.toThrow();
});

it("lets a failing factory fail the lookup and tries again at the next one", () => {
  let attempts = 0;
  const component = () => null;
  registerNativeComponent("RCTFlaky", () => {
    if (++attempts === 1) throw new Error("not ready");
    return component;
  });
  expect(() => requireNativeComponent("RCTFlaky")).toThrow("not ready");
  expect(requireNativeComponent("RCTFlaky")).toBe(component);
});

it("gives the library's component its props and its ref, and viewHandle follows the root view", async () => {
  const { factory, seen } = libraryComponent();
  registerNativeComponent("RCTMounted", factory);
  const Component = requireNativeComponent("RCTMounted") as unknown as ReturnType<
    ReturnType<typeof libraryComponent>["factory"]
  >;
  const scene = new RecordingSceneGraph(),
    input = new NativeInput(),
    ref = createRef<RokuViewHandle & { ping(): string }>(),
    changes: unknown[] = [];
  const root = createNativeRoot(scene, { input, text, viewport: { width: 800, height: 600 } });
  try {
    root.render(
      createElement(Component, {
        ref,
        label: "one",
        onChange: (event: unknown) => changes.push(event),
      }),
    );
    await root.whenCommitted();
    const handle = ref.current!;
    expect(handle.ping()).toBe("one");
    expect(changes).toEqual([{ nativeEvent: { value: 1 } }]);
    // The handle and the view it renders have the same node handle.
    const tag = findNodeHandle(seen.root!.current);
    expect(tag).toBeGreaterThan(0);
    expect(findNodeHandle(handle)).toBe(tag);
    expect(handle.nativeID).toBe((seen.root!.current as NativeViewHandle).nativeID);
    // The view's own methods work through the handle.
    const measured = vi.fn();
    handle.measure(measured);
    handle.measureInWindow(measured);
    await root.whenCommitted();
    expect(measured).toHaveBeenCalledTimes(2);
    const relative = vi.fn(),
      failed = vi.fn();
    handle.measureLayout(handle, relative, failed);
    await root.whenCommitted();
    expect(relative).toHaveBeenCalledTimes(1);
    expect(failed).not.toHaveBeenCalled();
    expect(() => {
      handle.focus();
      handle.requestTVFocus();
      handle.setNativeProps({});
    }).not.toThrow();

    root.render(createElement(Component, { ref, label: "two" }));
    await root.whenCommitted();
    expect(ref.current!.ping()).toBe("two");
    expect(findNodeHandle(ref.current)).toBe(tag);

    root.unmount();
    expect(findNodeHandle(handle)).toBe(null);
    const late = vi.fn();
    expect(() => {
      handle.measure(late);
      handle.measureInWindow(late);
      handle.measureLayout(handle, late, late);
      handle.focus();
      handle.requestTVFocus();
      handle.setNativeProps({ style: {} });
    }).not.toThrow();
    expect(handle.nativeID).toBe("");
    expect(late).not.toHaveBeenCalled();
  } finally {
    input.dispose();
  }
});

it("viewHandle on a ref that has no view yet resolves to null and does nothing", () => {
  const { factory, seen } = libraryComponent();
  registerNativeComponent("RCTNoView", factory);
  requireNativeComponent("RCTNoView");
  const root: { current: unknown } = { current: null };
  const handle = seen.platform!.viewHandle(root, {});
  expect(findNodeHandle(handle)).toBe(null);
  const callback = vi.fn();
  expect(() => {
    handle.measure(callback);
    handle.measureInWindow(callback);
    handle.measureLayout(handle, callback, callback);
    handle.requestTVFocus();
    handle.focus();
    handle.setNativeProps({});
  }).not.toThrow();
  expect(callback).not.toHaveBeenCalled();
});

it("lets the component's own methods win over the view's", () => {
  const { factory, seen } = libraryComponent();
  registerNativeComponent("RCTOverride", factory);
  requireNativeComponent("RCTOverride");
  const view = {
    nativeID: "view",
    measure: vi.fn(),
    measureInWindow: vi.fn(),
    measureLayout: vi.fn(),
    requestTVFocus: vi.fn(),
    focus: vi.fn(),
    setNativeProps: vi.fn(),
  };
  const own = vi.fn();
  const handle = seen.platform!.viewHandle({ current: view }, { setNativeProps: own, extra: 4 });
  handle.setNativeProps({ a: 1 });
  expect(own).toHaveBeenCalledWith({ a: 1 });
  expect(view.setNativeProps).not.toHaveBeenCalled();
  expect(handle.extra).toBe(4);
  handle.focus();
  handle.requestTVFocus();
  expect(view.focus).toHaveBeenCalledTimes(1);
  expect(view.requestTVFocus).toHaveBeenCalledTimes(1);
  expect(handle.nativeID).toBe("view");
});
