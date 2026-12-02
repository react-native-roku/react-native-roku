import { createElement, useSyncExternalStore, type ComponentType, type ReactElement } from "react";
import { warnOnce } from "../host/degrade";

export interface AlertButton {
  readonly text?: string;
  readonly onPress?: (value?: string) => void;
  readonly style?: "default" | "cancel" | "destructive";
  /** Gives this button initial focus instead of the first non-cancel button. */
  readonly isPreferred?: boolean;
}
export interface AlertOptions {
  /** Lets Back dismiss an alert that has no cancel button. */
  readonly cancelable?: boolean;
  readonly userInterfaceStyle?: "unspecified" | "light" | "dark";
  /** Runs when Back dismisses a cancelable alert that has no cancel button. */
  readonly onDismiss?: () => void;
}
export interface AlertRequest {
  readonly id: number;
  readonly title: string;
  readonly message?: string;
  readonly buttons: readonly AlertButton[];
  readonly options: AlertOptions;
}

// Alerts are process-wide like the upstream module; `AlertHost`, which
// `mountApplication` renders next to the app, shows them one at a time.
let queue: readonly AlertRequest[] = [];
const listeners = new Set<() => void>();
export const publish = (next: readonly AlertRequest[]) => {
  queue = next;
  for (const listener of [...listeners]) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const head = () => queue[0];
/** The alerts waiting to be shown, oldest first. */
export const pendingAlerts = () => queue;

/** Drops alerts that were never shown, so a retired application cannot leak
 * them into the next one. */
export function clearAlerts(): void {
  if (queue.length) publish([]);
}

/** Removes `request` once it resolves; a second resolution (a held key
 * repeating) cannot skip the next alert. Used by the dialog. */
export function resolveAlert(request: AlertRequest, after?: () => void): void {
  if (head() !== request) return;
  publish(queue.slice(1));
  if (!after) return;
  const warn = () =>
    warnOnce(
      "alert-callback",
      "C03_ALERT_CALLBACK",
      "An alert callback failed. The alert is closed and other alerts can still open.",
    );
  try {
    void Promise.resolve(after()).catch(warn);
  } catch {
    warn();
  }
}

let dialog: ComponentType<{ request: AlertRequest }> | undefined;
/** Alert.alert registers its dialog here, so an app that never alerts does not
 * bundle or initialize the dialog, Modal and Button. */
export function useAlertDialog(component: ComponentType<{ request: AlertRequest }>): void {
  dialog = component;
}

/** Shows the oldest pending `Alert.alert` as a focusable dialog. Rendered by
 * `mountApplication` beside the application, never by application code. */
export function AlertHost(): ReactElement | null {
  const request = useSyncExternalStore(subscribe, head);
  // The dialog stays mounted while alerts follow one another (see AlertDialog).
  return request && dialog ? createElement(dialog, { request }) : null;
}
