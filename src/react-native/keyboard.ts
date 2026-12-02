import { degraded, warnOnce } from "../host/degrade";
import type { TextEntrySession } from "../services/DeviceServices";

export type KeyboardEventName =
  | "keyboardWillShow"
  | "keyboardDidShow"
  | "keyboardWillHide"
  | "keyboardDidHide"
  | "keyboardWillChangeFrame"
  | "keyboardDidChangeFrame";
const eventNames: ReadonlySet<string> = new Set<KeyboardEventName>([
  "keyboardWillShow",
  "keyboardDidShow",
  "keyboardWillHide",
  "keyboardDidHide",
  "keyboardWillChangeFrame",
  "keyboardDidChangeFrame",
]);
/** Roku's keyboard is a dialog over the app, not a panel that resizes it, so
 * there is no keyboard area to avoid. */
export interface KeyboardEvent {
  readonly endCoordinates: { screenX: 0; screenY: 0; width: 0; height: 0 };
  readonly duration: 0;
  readonly easing: "keyboard";
  readonly isEventFromThisApp: true;
}
const keyboardEvent: KeyboardEvent = Object.freeze({
  endCoordinates: Object.freeze({ screenX: 0, screenY: 0, width: 0, height: 0 }),
  duration: 0,
  easing: "keyboard",
  isEventFromThisApp: true,
});
const listeners = new Map<KeyboardEventName, Set<(event: KeyboardEvent) => void>>();
const warnKeyboardListener = () =>
  warnOnce(
    "keyboard-listener",
    "C07_KEYBOARD_LISTENER",
    "A keyboard listener failed. The keyboard and other listeners can still continue.",
  );
const emit = (name: KeyboardEventName) => {
  for (const listener of [...(listeners.get(name) ?? [])])
    try {
      void Promise.resolve(listener(keyboardEvent)).catch(warnKeyboardListener);
    } catch {
      warnKeyboardListener();
    }
};
let visible = false;
let attempt = 0,
  generation = 0;
let current: { generation: number; dismiss(): void } | undefined;

/** A blur callback may synchronously focus another editor. The outer request
 * must not overwrite that newer focus transaction. */
export function prepareKeyboardFocus(): () => boolean {
  const request = ++attempt;
  current?.dismiss();
  return () => attempt === request;
}

export function trackKeyboardSession(
  session: TextEntrySession,
  dismiss: () => void,
  alive: () => boolean,
): () => void {
  const token = ++generation;
  const owner = { generation: token, dismiss };
  current = owner;
  visible = true;
  // Show is paired with an observed close: a port that cannot report closing
  // sends neither event.
  if (session.closed) emit("keyboardDidShow");
  if (session.closed) {
    // TextInput's result handler is registered first. Even a provider delivering
    // closure before its result cannot let a hide listener discard accepted text.
    void Promise.all([session.result, session.closed]).then(
      ([, observed]) => {
        if (observed !== true || generation !== token || !alive()) return;
        visible = false;
        emit("keyboardDidHide");
      },
      () => undefined,
    );
  }
  return () => {
    if (current === owner) {
      current = undefined;
      visible = false;
    }
  };
}

/** The keyboard events of React Native on Android TV: the Did events fire when
 * Roku's keyboard dialog opens and when it is observed to close; the Will and
 * frame events are accepted and never fire, as on Android. */
export const Keyboard = Object.freeze({
  addListener(name: KeyboardEventName, listener: (event: KeyboardEvent) => void) {
    if (!eventNames.has(name)) {
      // Upstream's event emitter accepts any name; nothing ever emits this one.
      degraded(
        "C07_KEYBOARD_EVENT",
        `Keyboard event ${String(name)} does not exist on Roku; the listener is never called.`,
      );
      return { remove: () => undefined };
    }
    let set = listeners.get(name);
    if (!set) listeners.set(name, (set = new Set()));
    set.add(listener);
    return {
      remove: () => {
        set.delete(listener);
      },
    };
  },
  removeAllListeners(name?: KeyboardEventName): void {
    if (name) listeners.delete(name);
    else listeners.clear();
  },
  dismiss(): void {
    current?.dismiss();
  },
  isVisible: (): boolean => visible,
  /** The keyboard covers no app area that layout could avoid. */
  metrics: (): undefined => undefined,
  scheduleLayoutAnimation(): void {},
});
