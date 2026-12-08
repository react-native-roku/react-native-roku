import { createElement, createRef } from "react";
import { expect, it, vi } from "vitest";
import { createNativeRoot } from "../createNativeRoot";
import { TextInput, type NativeTextInputHandle } from "../textInput";
import { RecordingSceneGraph } from "../../testing/RecordingSceneGraph";
import TextInputState, {
  blurTextInput,
  currentlyFocusedField,
  currentlyFocusedInput,
  focusTextInput,
  isTextInput,
  registerInput,
  unregisterInput,
} from "./TextInputState";
import binaryToBase64 from "./binaryToBase64";
import EventEmitter from "./EventEmitter";
import ExceptionsManager, { handleException } from "./ExceptionsManager";
import NativeComponentRegistry, { get } from "./NativeComponentRegistry";
import parseErrorStack from "./parseErrorStack";
import symbolicateStackTrace from "./symbolicateStackTrace";
import getDevServer from "./getDevServer";
import BatchedBridge from "./BatchedBridge";
import Promise_ from "./Promise";
import { polyfillGlobal } from "./PolyfillFunctions";
import reactNativePackage, { version } from "./reactNativePackage";

it("binaryToBase64 encodes buffers and views as React Native does", () => {
  expect(binaryToBase64(new Uint8Array([72, 105]).buffer)).toBe("SGk=");
  expect(binaryToBase64(new Uint8Array([0, 72, 105, 0]).subarray(1, 3))).toBe("SGk=");
  expect(binaryToBase64(new Uint8Array(0))).toBe("");
  expect(() => binaryToBase64("text" as never)).toThrow(/ArrayBuffer or typed array/);
});

it("the vendored EventEmitter binds a listener's context and removes subscriptions", () => {
  const emitter = new EventEmitter();
  const calls: unknown[] = [];
  const context = { name: "ctx" };
  const subscription = emitter.addListener(
    "event",
    function (this: unknown, value: unknown) {
      calls.push([this, value]);
    },
    context,
  );
  emitter.emit("event", 1);
  emitter.removeSubscription(subscription);
  emitter.emit("event", 2);
  expect(calls).toEqual([[context, 1]]);
  expect(emitter.listenerCount("event")).toBe(0);
});

it("the exceptions manager reports to console.error and accepts the installers", () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const failure = new Error("boom");
  ExceptionsManager.handleException(failure, true);
  handleException(failure);
  expect(error).toHaveBeenCalledTimes(2);
  expect(() => ExceptionsManager.installConsoleErrorReporter()).not.toThrow();
  expect(new ExceptionsManager.SyntheticError("x")).toBeInstanceOf(Error);
  error.mockRestore();
});

it("native component lookups draw children, and private helpers answer without a dev server", async () => {
  expect(NativeComponentRegistry.get).toBe(get);
  expect(typeof get("RNCSlider")).toBe("object");
  expect(NativeComponentRegistry.unstable_hasStaticViewConfig("X")).toBe(false);
  expect(
    parseErrorStack("Error: x\n    at fn (file.js:10:5)\n    at file.js:3:1\nname@other.js:7:2"),
  ).toEqual([
    { methodName: "fn", file: "file.js", lineNumber: 10, column: 5 },
    { methodName: "<unknown>", file: "file.js", lineNumber: 3, column: 1 },
    { methodName: "name", file: "other.js", lineNumber: 7, column: 2 },
  ]);
  expect(parseErrorStack(undefined)).toEqual([]);
  expect(await symbolicateStackTrace([{ methodName: "a" }])).toEqual({
    stack: [{ methodName: "a" }],
    codeFrame: null,
  });
  expect(getDevServer().bundleLoadedFromServer).toBe(false);
  expect(Promise_).toBe(Promise);
  expect(typeof BatchedBridge.registerCallableModule).toBe("function");
});

it("polyfillGlobal defines a global from a getter on first read", () => {
  const make = vi.fn(() => "value");
  polyfillGlobal("__rnrPolyfill", make);
  expect(make).not.toHaveBeenCalled();
  expect((globalThis as Record<string, unknown>).__rnrPolyfill).toBe("value");
  expect((globalThis as Record<string, unknown>).__rnrPolyfill).toBe("value");
  expect(make).toHaveBeenCalledTimes(1);
  delete (globalThis as Record<string, unknown>).__rnrPolyfill;
});

it("react-native/package.json names the release whose API Roku follows", () => {
  expect(version).toMatch(/^0\.86\.\d+/);
  expect(reactNativePackage).toEqual({ name: "react-native", version });
});

it("TextInputState follows the mounted TextInput that has focus", async () => {
  const scene = new RecordingSceneGraph();
  const ref = createRef<NativeTextInputHandle>();
  let closes = 0;
  const root = createNativeRoot(scene, {
    viewport: { width: 800, height: 600 },
    text: {
      prepare() {},
      metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 7 }),
    },
    services: {
      storage: { read: async () => null, write: async () => {} },
      randomUUID: () => "fixture",
      randomBytes: (length) => new Uint8Array(length),
      textEntry: {
        open: () => ({
          result: new Promise<string | null>(() => {}),
          close() {
            closes++;
          },
        }),
      },
    },
  });
  try {
    root.render(createElement(TextInput, { ref, defaultValue: "x" }));
    await root.whenCommitted();
    expect(TextInputState.currentlyFocusedInput()).toBeNull();
    expect(isTextInput(ref.current)).toBe(true);
    expect(isTextInput({})).toBe(false);
    expect(isTextInput(null)).toBe(false);
    focusTextInput(ref.current);
    expect(currentlyFocusedInput()).toBe(ref.current);
    expect(currentlyFocusedField()).toBe(ref.current);
    blurTextInput(ref.current);
    expect(closes).toBe(1);
    expect(currentlyFocusedInput()).toBeNull();
    // Missing inputs and registration calls are harmless.
    expect(() => {
      focusTextInput(null);
      blurTextInput(undefined);
      registerInput({});
      unregisterInput({});
    }).not.toThrow();
  } finally {
    root.unmount();
  }
});
