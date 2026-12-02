import type { NativeRemoteEvent, NativeRemoteKey } from "../react-native/NativeInput";
import type { RecordedSceneNode } from "./RecordingSceneGraph";

/** The subset of a DOM event target that the preview controls use. */
export interface PreviewEventTarget {
  addEventListener(type: string, listener: (event: never) => void): void;
  removeEventListener(type: string, listener: (event: never) => void): void;
}
export interface PreviewKeyboardEvent {
  readonly key: string;
  readonly repeat: boolean;
  readonly target?: unknown;
  preventDefault(): void;
}

/** The keys a browser sends for each remote key, as in a TV simulator. */
export const previewKeyMap: Readonly<Record<string, NativeRemoteKey>> = Object.freeze({
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  Enter: "select",
  " ": "select",
  Escape: "back",
  Backspace: "back",
});

export interface PreviewRemoteOptions {
  readonly app: { remote(event: NativeRemoteEvent): boolean };
  /** Keyboard events come from here, normally `document`. */
  readonly keys: PreviewEventTarget;
  /** On-screen remote buttons: each press sends a full down and up for its key. */
  readonly buttons?: Iterable<{
    readonly key: NativeRemoteKey;
    readonly target: PreviewEventTarget;
  }>;
  /** While text entry is open the browser keeps its own keyboard. */
  readonly textEntry?: { isOpen(): boolean };
  /** Whether Enter and Space on this event's target belong to the page (a real button or link). */
  readonly ownsKey?: (event: PreviewKeyboardEvent) => boolean;
  /** Called after an on-screen button press, for example to return focus to the canvas. */
  readonly afterButton?: () => void;
}
export interface PreviewRemote {
  /** Send a key as the remote would, unless the preview was stopped or text entry is open. */
  send(key: NativeRemoteKey): void;
  readonly stopped: boolean;
  /** Stop translating events and remove every listener. Safe to repeat. */
  dispose(): void;
}

/** Wire browser keys and on-screen buttons to an application's remote. */
export function bindPreviewRemote(options: PreviewRemoteOptions): PreviewRemote {
  const removals: Array<() => void> = [];
  let stopped = false;
  const listen = <E>(target: PreviewEventTarget, type: string, handler: (event: E) => void) => {
    const listener = handler as unknown as (event: never) => void;
    target.addEventListener(type, listener);
    removals.push(() => target.removeEventListener(type, listener));
  };
  const blocked = () => stopped || options.textEntry?.isOpen() === true;
  const send = (key: NativeRemoteKey) => {
    if (blocked()) return;
    options.app.remote({ key, phase: "down" });
    options.app.remote({ key, phase: "up" });
  };
  for (const { key, target } of options.buttons ?? [])
    listen(target, "click", () => {
      send(key);
      if (!blocked()) options.afterButton?.();
    });
  for (const phase of ["keydown", "keyup"] as const)
    listen<PreviewKeyboardEvent>(options.keys, phase, (event) => {
      if (blocked()) return;
      if ((event.key === "Enter" || event.key === " ") && options.ownsKey?.(event)) return;
      const key = previewKeyMap[event.key];
      if (!key) return;
      event.preventDefault();
      options.app.remote({
        key,
        phase: phase === "keyup" ? "up" : event.repeat ? "repeat" : "down",
      });
    });
  return {
    send,
    get stopped() {
      return stopped;
    },
    dispose() {
      stopped = true;
      for (const remove of removals.splice(0)) remove();
    },
  };
}

type PreviewNode = Pick<RecordedSceneNode, "type" | "fields">;
export interface PreviewScene {
  readonly nodes: ReadonlyMap<unknown, PreviewNode>;
  readonly focusRequests: readonly string[];
  readonly focusRequestSequence: number;
  readonly listenerCount: number;
  emit(node: never, field: string, value: unknown): void;
}

export interface PreviewFocusObserverOptions {
  readonly requestFrame: (callback: () => void) => number;
  readonly cancelFrame: (handle: number) => void;
  /** Observation is a host fixture; return false to pause it (a page toggle). */
  readonly enabled?: () => boolean;
  /** Run once per frame, before observing, for page-owned housekeeping. */
  readonly onFrame?: () => void;
}
export interface PreviewFocusObserver {
  /** The focus request sequence that was last answered. */
  readonly observedSequence: number;
  stop(): void;
}

/**
 * A browser has no render thread to confirm focus. Answer the newest focus
 * request with the `focusedChild` observation a Roku would send, so focus
 * styles and handlers run. This is a host fixture, never device evidence.
 */
export function observePreviewFocus(
  scene: PreviewScene,
  options: PreviewFocusObserverOptions,
): PreviewFocusObserver {
  let observed = -1,
    frame = 0,
    stopped = false;
  const step = () => {
    if (stopped) return;
    options.onFrame?.();
    const id = scene.focusRequests.at(-1);
    if (id && options.enabled?.() !== false && scene.focusRequestSequence !== observed) {
      const node = [...scene.nodes.values()].find(
        (value) => value.fields.id === id && value.fields.focusable === true,
      );
      if (node) {
        observed = scene.focusRequestSequence;
        scene.emit(node as never, "focusedChild", id);
      }
    }
    frame = options.requestFrame(step);
  };
  frame = options.requestFrame(step);
  return {
    get observedSequence() {
      return observed;
    },
    stop() {
      stopped = true;
      options.cancelFrame(frame);
    },
  };
}

/** Counts and focus state for a development status panel. It never includes media addresses. */
export function previewSceneSnapshot(scene: PreviewScene, observedFocusSequence = -1) {
  const nodes = [...scene.nodes.values()];
  return {
    nodes: scene.nodes.size,
    listeners: scene.listenerCount,
    videos: nodes
      .filter((node) => node.type === "video")
      .map((node) => ({
        state: node.fields.state ?? null,
        control: node.fields.control ?? null,
        position: node.fields.position ?? null,
        // Content holds admitted URLs and stays out of status.
        hasContent: Boolean(node.fields.content),
      })),
    focus: {
      requested: scene.focusRequests.at(-1) ?? null,
      requestSequence: scene.focusRequestSequence,
      observedFixtureSequence: observedFocusSequence,
      candidates: nodes
        .filter((node) => node.fields.focusable)
        .map((node) => node.fields.id)
        .slice(0, 256),
    },
  };
}

/**
 * Publish a video sample a developer chose, as the native video node would.
 * The browser decodes nothing, so this is the only way to exercise playing
 * and paused UI. Returns the position used, or undefined when no video is mounted.
 */
export function injectPreviewVideoSample(
  scene: PreviewScene,
  state: "playing" | "paused",
  duration = 30,
): number | undefined {
  const video = [...scene.nodes.values()].find((node) => node.type === "video");
  if (!video) return undefined;
  const position = typeof video.fields.seek === "number" ? video.fields.seek : 1;
  scene.emit(video as never, "duration", duration);
  scene.emit(video as never, "state", state);
  scene.emit(video as never, "position", position);
  scene.emit(video as never, "positionInfo", { epoch: 0, video: position, audio: position });
  return position;
}
