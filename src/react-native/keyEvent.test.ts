import { createElement } from "react";
import { afterEach, expect, it } from "vitest";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import { Text } from "./primitives";
import KeyEvent, {
  keyCodes,
  onKeyDownListener,
  onKeyMultipleListener,
  onKeyUpListener,
  removeKeyDownListener,
  removeKeyMultipleListener,
  removeKeyUpListener,
} from "./keyEvent";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { developmentWarnings } from "../host/degrade.fixture";

const warnings = developmentWarnings();
const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 7 }),
};
function mounted() {
  const input = new NativeInput();
  const root = createNativeRoot(new RecordingSceneGraph(), {
    viewport: { width: 800, height: 600 },
    text,
    input,
  });
  root.render(createElement(Text, {}, "app"));
  return {
    input,
    close: () => {
      KeyEvent.removeKeyDownListener();
      KeyEvent.removeKeyUpListener();
      KeyEvent.removeKeyMultipleListener();
      root.unmount();
      input.dispose();
    },
  };
}
let close: (() => void) | undefined;
afterEach(() => {
  close?.();
  close = undefined;
});

it("maps the Roku remote onto Android key codes", () => {
  expect(keyCodes).toEqual({
    up: 19,
    down: 20,
    left: 21,
    right: 22,
    select: 23,
    back: 4,
    playPause: 85,
    rewind: 89,
    fastForward: 90,
    options: 82,
  });
});

it("delivers key down and up as Android events, and a held key as onKeyMultiple", () => {
  const app = mounted();
  close = app.close;
  const events: unknown[] = [];
  onKeyDownListener((event) => events.push(["down", event]));
  onKeyUpListener((event) => events.push(["up", event]));
  onKeyMultipleListener((event) => events.push(["multiple", event]));
  app.input.dispatch({ key: "right", phase: "down" });
  app.input.dispatch({ key: "right", phase: "repeat" });
  app.input.dispatch({ key: "right", phase: "repeat" });
  app.input.dispatch({ key: "right", phase: "up" });
  app.input.dispatch({ key: "playPause", phase: "down" });
  app.input.dispatch({ key: "playPause", phase: "up" });
  app.input.dispatch({ key: "options", phase: "down" });
  expect(events).toEqual([
    ["down", { keyCode: 22, action: 0, pressedKey: "\u0000" }],
    ["multiple", { keyCode: 22, action: 0, repeatcount: 1, characters: "", pressedKey: "\u0000" }],
    ["multiple", { keyCode: 22, action: 0, repeatcount: 2, characters: "", pressedKey: "\u0000" }],
    ["up", { keyCode: 22, action: 1, pressedKey: "\u0000" }],
    ["down", { keyCode: 85, action: 0, pressedKey: "\u0000" }],
    ["up", { keyCode: 85, action: 1, pressedKey: "\u0000" }],
    ["down", { keyCode: 82, action: 0, pressedKey: "\u0000" }],
  ]);
});

it("restarts the repeat count on each press and ignores long-press events", () => {
  const app = mounted();
  close = app.close;
  const counts: number[] = [];
  onKeyMultipleListener((event) => counts.push(event.repeatcount));
  for (let press = 0; press < 2; press++) {
    app.input.dispatch({ key: "down", phase: "down" });
    app.input.dispatch({ key: "down", phase: "repeat" });
    app.input.dispatch({ key: "down", phase: "repeat" });
    app.input.dispatch({ key: "down", phase: "up" });
  }
  expect(counts).toEqual([1, 2, 1, 2]);
});

it("keeps one listener per kind, removes it, and never consumes a key", () => {
  const app = mounted();
  close = app.close;
  const first: number[] = [],
    second: number[] = [];
  onKeyDownListener((event) => first.push(event.keyCode));
  onKeyDownListener((event) => second.push(event.keyCode));
  expect(app.input.observerCount).toBe(1);
  // Back is not handled by a listener, so the app's BackHandler still decides.
  expect(app.input.dispatch({ key: "back", phase: "down" })).toBe(false);
  expect(first).toEqual([]);
  expect(second).toEqual([4]);
  removeKeyDownListener();
  removeKeyUpListener();
  removeKeyMultipleListener();
  expect(app.input.observerCount).toBe(0);
  app.input.dispatch({ key: "back", phase: "down" });
  expect(second).toEqual([4]);
});

it("observes async Android-style listeners without giving them key ownership", async () => {
  const app = mounted();
  close = app.close;
  onKeyDownListener(() => true);
  expect(app.input.dispatch({ key: "back", phase: "down" })).toBe(false);
  const keys: number[] = [];
  onKeyDownListener(async (event) => {
    keys.push(event.keyCode);
    if (keys.length === 1) throw new Error("key observer rejected");
  });
  expect(app.input.dispatch({ key: "back", phase: "down" })).toBe(false);
  app.input.dispatch({ key: "right", phase: "down" });
  await Promise.resolve();
  expect(keys).toEqual([4, 22]);
  expect(warnings.count("C07_REMOTE_OBSERVER")).toBe(1);
});

it("warns once and delivers nothing when no Roku app is mounted", () => {
  // Runs outside any mounted root: the listener cannot read the remote.
  onKeyDownListener(() => {});
  onKeyUpListener(() => {});
  const messages = warnings.all().filter((line) => line.includes("react-native-keyevent"));
  expect(messages).toHaveLength(1);
});
