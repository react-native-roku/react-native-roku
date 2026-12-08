import { createContext } from "react";
import { Dimensions, Platform } from "./environment";
import { DeviceEventEmitter } from "./nativeModules";

/** React already batches the updates of one event or task, so there is
 * nothing to open: the function runs once with the bookkeeping value. */
export function unstable_batchedUpdates<T>(fn: (bookkeeping: T) => void, bookkeeping: T): void {
  fn(bookkeeping);
}

/** React Native's named text characters. */
export const UTFSequence = Object.freeze({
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
  NEWLINE: "\u000A",
  PIZZA: "🍕",
  TRIANGLE_LEFT: "◀",
  TRIANGLE_RIGHT: "▶",
});

/** The React Native release this package follows (the same numbers as
 * `Platform.constants.reactNativeVersion`). */
export const ReactNativeVersion = Object.freeze({
  ...Platform.constants.reactNativeVersion,
  getVersionString(): string {
    const { major, minor, patch, prerelease } = Platform.constants.reactNativeVersion;
    return `${major}.${minor}.${patch}${prerelease ? `-${prerelease}` : ""}`;
  },
});

/** The tag of a root view. A Roku host has no root tags, so the value is 0 as
 * it is outside of any React Native root. */
export const RootTagContext = createContext<number>(0);

/** What React Native's `DeviceInfo.getConstants()` reports: the window and the
 * screen, which are the same on a TV. */
export const DeviceInfo = Object.freeze({
  getConstants() {
    return {
      Dimensions: { window: Dimensions.get("window"), screen: Dimensions.get("screen") },
    };
  },
});

/** The same emitter as `DeviceEventEmitter`, as upstream. */
export const NativeAppEventEmitter = DeviceEventEmitter;

/** How many items React Native's virtual collections render first. Only
 * `unstable_createVirtualCollectionView` reads it, and that is unsupported. */
export const unstable_DEFAULT_INITIAL_NUM_TO_RENDER = 7;

/** The modes of React Native's `VirtualView`. `VirtualView` is unsupported;
 * the enum is exported so code that compares against it keeps loading. */
const modes = { Visible: 0, Prerender: 1, Hidden: 2 } as const;
type ModeName = keyof typeof modes;
type ModeValue = (typeof modes)[ModeName];
const names = Object.keys(modes) as ModeName[];
export const VirtualViewMode = Object.freeze({
  ...modes,
  cast(value: unknown): ModeValue | undefined {
    return names.map((name) => modes[name]).find((mode) => mode === value);
  },
  getName(value: ModeValue): ModeName | undefined {
    return names.find((name) => modes[name] === value);
  },
  isValid(value: unknown): value is ModeValue {
    return names.some((name) => modes[name] === value);
  },
  members(): IterableIterator<ModeValue> {
    return names.map((name) => modes[name])[Symbol.iterator]();
  },
});

/** Android's native dialog module. React Native exports `null` where it does
 * not exist (iOS), and so does this package. */
export const NativeDialogManagerAndroid: null = null;
