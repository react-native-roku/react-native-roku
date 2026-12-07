import { createContext, createElement, useContext } from "react";
import { describe, expect, it, vi } from "vitest";
import * as ReactNative from "./index";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { Text } from "./primitives";
import { DeviceEventEmitter, EventEmitter } from "./nativeModules";
import { SectionList } from "./sectionList";
import { Platform } from "./environment";
import {
  DeviceInfo,
  NativeAppEventEmitter,
  NativeDialogManagerAndroid,
  ReactNativeVersion,
  RootTagContext,
  UTFSequence,
  VirtualViewMode,
  unstable_DEFAULT_INITIAL_NUM_TO_RENDER,
  unstable_batchedUpdates,
} from "./utilities";

const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 8 }),
};

describe("unstable_batchedUpdates", () => {
  it("runs the function once with the bookkeeping value", () => {
    const fn = vi.fn();
    const bookkeeping = { id: 1 };
    expect(unstable_batchedUpdates(fn, bookkeeping)).toBeUndefined();
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith(bookkeeping);
  });

  it("lets an error from the function through", () => {
    expect(() =>
      unstable_batchedUpdates(() => {
        throw new Error("boom");
      }, 0),
    ).toThrow("boom");
  });

  it("is what the adapter exports", () => {
    expect(ReactNative.unstable_batchedUpdates).toBe(unstable_batchedUpdates);
  });
});

describe("UTFSequence", () => {
  it("has React Native's characters and cannot be changed", () => {
    expect(UTFSequence).toEqual({
      BOM: "﻿",
      BULLET: "•",
      BULLET_SP: " • ",
      MDASH: "—",
      MDASH_SP: " — ",
      MIDDOT: "·",
      MIDDOT_KATAKANA: "・",
      MIDDOT_SP: " · ",
      NBSP: " ",
      NDASH: "–",
      NDASH_SP: " – ",
      NEWLINE: "\n",
      PIZZA: "🍕",
      TRIANGLE_LEFT: "◀",
      TRIANGLE_RIGHT: "▶",
    });
    expect(Object.isFrozen(UTFSequence)).toBe(true);
  });
});

describe("ReactNativeVersion and DeviceInfo", () => {
  it("ReactNativeVersion reports the cohort Platform.constants reports", () => {
    const { major, minor, patch, prerelease } = Platform.constants.reactNativeVersion;
    expect(ReactNativeVersion).toMatchObject({ major, minor, patch, prerelease });
    expect(ReactNativeVersion.getVersionString()).toBe(`${major}.${minor}.${patch}`);
    expect(ReactNativeVersion.getVersionString()).toBe("0.88.1");
  });

  it("DeviceInfo.getConstants reports the window and the screen of a mounted host", () => {
    const scene = new RecordingSceneGraph(),
      root = createNativeRoot(scene, { text, viewport: { width: 640, height: 360 } });
    try {
      root.render(createElement(Text, {}, "x"));
      root.flush();
      const { Dimensions } = DeviceInfo.getConstants();
      expect(Dimensions.window).toMatchObject({ width: 640, height: 360 });
      expect(Dimensions.screen).toEqual(Dimensions.window);
    } finally {
      root.unmount();
    }
  });
});

describe("RootTagContext", () => {
  it("is a React context whose default tag is 0", async () => {
    const scene = new RecordingSceneGraph(),
      root = createNativeRoot(scene, { text, viewport: { width: 640, height: 360 } });
    const seen: number[] = [];
    function Probe() {
      seen.push(useContext(RootTagContext));
      return null;
    }
    try {
      root.render(createElement(Probe));
      root.flush();
      root.render(createElement(RootTagContext.Provider, { value: 7 }, createElement(Probe)));
      root.flush();
    } finally {
      root.unmount();
    }
    expect(seen.slice(0, 1)).toEqual([0]);
    expect(seen).toContain(7);
    expect(createContext(0)).not.toBe(RootTagContext);
  });
});

describe("EventEmitter and NativeAppEventEmitter", () => {
  it("EventEmitter delivers, counts, unsubscribes and clears", () => {
    const emitter = new EventEmitter(),
      a = vi.fn(),
      b = vi.fn();
    const subscription = emitter.addListener("tick", a);
    emitter.addListener("tick", b);
    expect(emitter.listenerCount("tick")).toBe(2);
    emitter.emit("tick", 1, "two");
    expect(a).toHaveBeenCalledWith(1, "two");
    subscription.remove();
    subscription.remove();
    emitter.emit("tick", 3);
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(2);
    emitter.removeAllListeners("tick");
    expect(emitter.listenerCount("tick")).toBe(0);
    emitter.addListener("other", a);
    emitter.removeAllListeners();
    expect(emitter.listenerCount("other")).toBe(0);
    expect(ReactNative.EventEmitter).toBe(EventEmitter);
  });

  it("NativeAppEventEmitter is DeviceEventEmitter", () => {
    expect(NativeAppEventEmitter).toBe(DeviceEventEmitter);
    const listener = vi.fn();
    const subscription = NativeAppEventEmitter.addListener("appEvent", listener);
    DeviceEventEmitter.emit("appEvent", 5);
    subscription.remove();
    expect(listener).toHaveBeenCalledWith(5);
  });
});

describe("constants", () => {
  it("VirtualViewMode has React Native's values and enum helpers", () => {
    expect([VirtualViewMode.Visible, VirtualViewMode.Prerender, VirtualViewMode.Hidden]).toEqual([
      0, 1, 2,
    ]);
    expect(VirtualViewMode.cast(1)).toBe(1);
    expect(VirtualViewMode.cast(9)).toBeUndefined();
    expect(VirtualViewMode.getName(2)).toBe("Hidden");
    expect(VirtualViewMode.isValid(0)).toBe(true);
    expect(VirtualViewMode.isValid("x")).toBe(false);
    expect([...VirtualViewMode.members()]).toEqual([0, 1, 2]);
  });

  it("exports the default initial count and a null NativeDialogManagerAndroid", () => {
    expect(unstable_DEFAULT_INITIAL_NUM_TO_RENDER).toBe(7);
    expect(NativeDialogManagerAndroid).toBeNull();
  });
});

describe("VirtualizedSectionList", () => {
  it("is the SectionList of this adapter", () => {
    expect(ReactNative.VirtualizedSectionList).toBe(SectionList);
  });
});
