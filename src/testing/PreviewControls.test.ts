import { expect, it, vi } from "vitest";
import type { NativeRemoteEvent } from "../react-native/NativeInput";
import type { CanvasSceneGraph } from "./CanvasSceneGraph";
import {
  bindPreviewRemote,
  injectPreviewVideoSample,
  observePreviewFocus,
  previewSceneSnapshot,
  type PreviewEventTarget,
  type PreviewKeyboardEvent,
  type PreviewScene,
} from "./PreviewControls";

class Target implements PreviewEventTarget {
  readonly listeners = new Map<string, Set<(event: never) => void>>();
  addEventListener(type: string, listener: (event: never) => void) {
    const set = this.listeners.get(type) ?? new Set();
    set.add(listener);
    this.listeners.set(type, set);
  }
  removeEventListener(type: string, listener: (event: never) => void) {
    this.listeners.get(type)?.delete(listener);
  }
  fire(type: string, event: unknown = {}) {
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener(event as never);
  }
  get count() {
    return [...this.listeners.values()].reduce((total, set) => total + set.size, 0);
  }
}
const key = (value: string, extra: Partial<PreviewKeyboardEvent> = {}) => {
  const preventDefault = vi.fn();
  return { event: { key: value, repeat: false, preventDefault, ...extra }, preventDefault };
};

it("maps browser keys to remote phases and repeats", () => {
  const keys = new Target(),
    app = { remote: vi.fn((_event: NativeRemoteEvent) => true) };
  const remote = bindPreviewRemote({ app, keys });
  const down = key("ArrowDown");
  keys.fire("keydown", down.event);
  keys.fire("keydown", { ...down.event, repeat: true });
  keys.fire("keyup", down.event);
  expect(down.preventDefault).toHaveBeenCalledTimes(3);
  expect(app.remote.mock.calls.map(([event]) => event)).toEqual([
    { key: "down", phase: "down" },
    { key: "down", phase: "repeat" },
    { key: "down", phase: "up" },
  ]);
  for (const [browser, expected] of [
    ["Backspace", "back"],
    ["Escape", "back"],
    [" ", "select"],
    ["Enter", "select"],
  ] as const) {
    app.remote.mockClear();
    keys.fire("keydown", key(browser).event);
    expect(app.remote).toHaveBeenCalledWith({ key: expected, phase: "down" });
  }
  const ignored = key("a");
  app.remote.mockClear();
  keys.fire("keydown", ignored.event);
  expect(app.remote).not.toHaveBeenCalled();
  expect(ignored.preventDefault).not.toHaveBeenCalled();
  remote.dispose();
});

it("leaves Enter and Space to page controls and text entry to the browser", () => {
  const keys = new Target(),
    app = { remote: vi.fn((_event: NativeRemoteEvent) => true) };
  let open = false;
  const remote = bindPreviewRemote({
    app,
    keys,
    textEntry: { isOpen: () => open },
    ownsKey: (event) => event.target === "button",
  });
  const owned = key("Enter", { target: "button" });
  keys.fire("keydown", owned.event);
  expect(app.remote).not.toHaveBeenCalled();
  expect(owned.preventDefault).not.toHaveBeenCalled();
  keys.fire("keydown", key("ArrowUp", { target: "button" }).event);
  expect(app.remote).toHaveBeenCalledOnce();
  open = true;
  app.remote.mockClear();
  keys.fire("keydown", key("ArrowUp").event);
  remote.send("select");
  expect(app.remote).not.toHaveBeenCalled();
  remote.dispose();
});

it("sends a full press from an on-screen button and removes every listener on dispose", () => {
  const keys = new Target(),
    button = new Target(),
    app = { remote: vi.fn((_event: NativeRemoteEvent) => true) },
    after = vi.fn();
  const remote = bindPreviewRemote({
    app,
    keys,
    buttons: [{ key: "left", target: button }],
    afterButton: after,
  });
  button.fire("click");
  expect(app.remote.mock.calls.map(([event]) => event)).toEqual([
    { key: "left", phase: "down" },
    { key: "left", phase: "up" },
  ]);
  expect(after).toHaveBeenCalledOnce();
  expect(keys.count + button.count).toBe(3);
  expect(remote.stopped).toBe(false);
  remote.dispose();
  remote.dispose();
  expect(remote.stopped).toBe(true);
  expect(keys.count + button.count).toBe(0);
  remote.send("up");
  expect(app.remote).toHaveBeenCalledTimes(2);
});

function scene(nodes: Array<{ type: string; fields: Record<string, unknown> }> = []) {
  const emitted: Array<[unknown, string, unknown]> = [];
  const value: PreviewScene & { requests: string[]; sequence: number } = {
    requests: [],
    sequence: 0,
    nodes: new Map(nodes.map((node, index) => [index, node])),
    get focusRequests() {
      return value.requests;
    },
    get focusRequestSequence() {
      return value.sequence;
    },
    listenerCount: 3,
    emit: (node, field, payload) => void emitted.push([node, field, payload]),
  };
  return { value, emitted };
}

it("answers each new focus request once with the observation a device would send", () => {
  const button = { type: "Group", fields: { id: "play", focusable: true } };
  const { value, emitted } = scene([
    { type: "Group", fields: { id: "play", focusable: false } },
    button,
  ]);
  let pending: (() => void) | undefined,
    enabled = true;
  const cancelled: number[] = [];
  const frames = vi.fn();
  const observer = observePreviewFocus(value, {
    requestFrame: (callback) => {
      pending = callback;
      return 7;
    },
    cancelFrame: (handle) => cancelled.push(handle),
    enabled: () => enabled,
    onFrame: frames,
  });
  const tick = () => pending!();
  tick();
  expect(emitted).toEqual([]);
  value.requests.push("play");
  value.sequence = 1;
  enabled = false;
  tick();
  expect(emitted).toEqual([]);
  enabled = true;
  tick();
  tick();
  expect(emitted).toEqual([[button, "focusedChild", "play"]]);
  expect(observer.observedSequence).toBe(1);
  value.sequence = 2;
  tick();
  expect(emitted).toHaveLength(2);
  expect(frames).toHaveBeenCalledTimes(5);
  observer.stop();
  expect(cancelled).toEqual([7]);
  value.sequence = 3;
  const before = emitted.length;
  tick();
  expect(emitted).toHaveLength(before);
});

it("summarizes scene counts and focus without media addresses", () => {
  const { value } = scene([
    { type: "Video", fields: {} },
    {
      type: "video",
      fields: {
        state: "playing",
        control: "play",
        position: 4,
        content: { url: "https://secret" },
      },
    },
    { type: "Group", fields: { id: "a", focusable: true } },
  ]);
  value.requests.push("a");
  value.sequence = 2;
  const snapshot = previewSceneSnapshot(value, 1);
  expect(snapshot).toEqual({
    nodes: 3,
    listeners: 3,
    videos: [{ state: "playing", control: "play", position: 4, hasContent: true }],
    focus: { requested: "a", requestSequence: 2, observedFixtureSequence: 1, candidates: ["a"] },
  });
  expect(JSON.stringify(snapshot)).not.toContain("secret");
});

it("injects a developer-chosen video sample only when a video is mounted", () => {
  const empty = scene();
  expect(injectPreviewVideoSample(empty.value, "playing")).toBeUndefined();
  expect(empty.emitted).toEqual([]);
  const video = { type: "video", fields: { seek: 12 } };
  const { value, emitted } = scene([video]);
  expect(injectPreviewVideoSample(value, "paused")).toBe(12);
  expect(emitted.map(([, field]) => field)).toEqual([
    "duration",
    "state",
    "position",
    "positionInfo",
  ]);
  expect(emitted[1][2]).toBe("paused");
  expect(emitted[3][2]).toEqual({ epoch: 0, video: 12, audio: 12 });
});

it("accepts the canvas scene graph as its scene", () => {
  const accepts = (_scene: PreviewScene) => {};
  void (() => accepts(null as unknown as CanvasSceneGraph));
});
