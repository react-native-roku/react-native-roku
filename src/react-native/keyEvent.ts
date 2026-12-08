// react-native-keyevent on a Roku. The library gives an Android TV app the raw
// key codes of its remote; the apps that use it (react-tv-space-navigation, the
// Amazon multi-TV sample) drive their own focus from them. Here the same listeners
// receive Android-style events made from the remote keys this package already
// reports to `TVEventHandler`: the same key codes, `action` 0 for down and 1 for up,
// and a held key as `onKeyMultiple` (the library's README sends a first press to
// `onKeyDown` only, and every repeat to `onKeyMultiple`).
//
// Like the library, each kind has one listener: setting another replaces it. A
// listener only observes. It never consumes a key, so the app's own focus and Back
// handling still run.
import { degraded } from "../host/degrade";
import { TVEventHandler } from "./environment";
import type { NativeRemoteKey, TVEvent } from "./NativeInput";

/** The `android.view.KeyEvent` code of each key a Roku remote sends. */
export const keyCodes: Readonly<Record<NativeRemoteKey, number>> = Object.freeze({
  up: 19, // KEYCODE_DPAD_UP
  down: 20, // KEYCODE_DPAD_DOWN
  left: 21, // KEYCODE_DPAD_LEFT
  right: 22, // KEYCODE_DPAD_RIGHT
  select: 23, // KEYCODE_DPAD_CENTER
  back: 4, // KEYCODE_BACK
  playPause: 85, // KEYCODE_MEDIA_PLAY_PAUSE
  rewind: 89, // KEYCODE_MEDIA_REWIND
  fastForward: 90, // KEYCODE_MEDIA_FAST_FORWARD
  options: 82, // KEYCODE_MENU (the * key)
});

export interface KeyEventData {
  readonly keyCode: number;
  /** 0 is `ACTION_DOWN`, 1 is `ACTION_UP`. */
  readonly action: 0 | 1;
  /** The character the key types: Android's `\0` for the remote's keys, which type none. */
  readonly pressedKey: string;
}
export interface KeyMultipleEventData {
  readonly keyCode: number;
  readonly action: 0;
  /** How many repeats of this press have been sent, from 1. */
  readonly repeatcount: number;
  readonly characters: string;
  readonly pressedKey: string;
}
type Kind = "down" | "up" | "multiple";
type Listener<Data> = (event: Data) => void;

const pressedKey = "\u0000";
const active: Partial<Record<Kind, { readonly remove: () => void }>> = {};

function forwardNotification<Data>(listener: Listener<Data>, event: Data): unknown {
  const result: unknown = listener(event);
  // KeyEvent is observational. Preserve a pending result for TVEventHandler
  // to observe without turning a synchronous true into key ownership.
  return result === true ? undefined : result;
}

function listen(kind: Kind, listener: Listener<never>): void {
  stop(kind);
  let subscription: { remove(): void };
  /** Repeats counted since each key went down, by this listener. */
  const repeats = new Map<NativeRemoteKey, number>();
  try {
    subscription = TVEventHandler.addListener((event: TVEvent) => {
      const key = event.eventType as NativeRemoteKey;
      if (!Object.hasOwn(keyCodes, key)) return;
      const keyCode = keyCodes[key];
      if (event.eventKeyAction === 1) {
        repeats.delete(key);
        if (kind === "up")
          return forwardNotification(listener as Listener<KeyEventData>, {
            keyCode,
            action: 1,
            pressedKey,
          });
      } else if (event.repeat) {
        const count = (repeats.get(key) ?? 0) + 1;
        repeats.set(key, count);
        if (kind === "multiple")
          return forwardNotification(listener as Listener<KeyMultipleEventData>, {
            keyCode,
            action: 0,
            repeatcount: count,
            characters: "",
            pressedKey,
          });
      } else {
        repeats.delete(key);
        if (kind === "down")
          return forwardNotification(listener as Listener<KeyEventData>, {
            keyCode,
            action: 0,
            pressedKey,
          });
      }
    });
  } catch {
    degraded(
      "C32_PLATFORM_API",
      "react-native-keyevent listeners need a mounted Roku app to read the remote; no key will be delivered to this listener",
      "keyevent-host",
    );
    return;
  }
  active[kind] = subscription;
}
function stop(kind: Kind): void {
  active[kind]?.remove();
  delete active[kind];
}

export function onKeyDownListener(listener: Listener<KeyEventData>): void {
  listen("down", listener);
}
export function onKeyUpListener(listener: Listener<KeyEventData>): void {
  listen("up", listener);
}
export function onKeyMultipleListener(listener: Listener<KeyMultipleEventData>): void {
  listen("multiple", listener);
}
export function removeKeyDownListener(): void {
  stop("down");
}
export function removeKeyUpListener(): void {
  stop("up");
}
export function removeKeyMultipleListener(): void {
  stop("multiple");
}

const KeyEvent = Object.freeze({
  onKeyDownListener,
  onKeyUpListener,
  onKeyMultipleListener,
  removeKeyDownListener,
  removeKeyUpListener,
  removeKeyMultipleListener,
});
export default KeyEvent;
