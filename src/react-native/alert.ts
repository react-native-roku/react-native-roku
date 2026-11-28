import { createElement, useSyncExternalStore, type ReactElement } from "react";
import { RokuHostError } from "../scene/sceneGraph.types";
import { Modal } from "./modal";
import { Button } from "./button";
import { Text, View } from "./primitives";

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
interface AlertRequest {
  readonly id: number;
  readonly title: string;
  readonly message?: string;
  readonly buttons: readonly AlertButton[];
  readonly options: AlertOptions;
}

// Alerts are process-wide like the upstream module; `AlertHost`, which
// `mountApplication` renders next to the app, shows them one at a time.
let queue: readonly AlertRequest[] = [],
  sequence = 0;
const listeners = new Set<() => void>();
const publish = (next: readonly AlertRequest[]) => {
  queue = next;
  for (const listener of [...listeners]) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const head = () => queue[0];

/** Drops alerts that were never shown, so a retired application cannot leak
 * them into the next one. */
export function clearAlerts(): void {
  if (queue.length) publish([]);
}

const maximumButtons = 3;
function alert(
  title: string,
  message?: string,
  buttons?: readonly AlertButton[],
  options: AlertOptions = {},
): void {
  if (typeof title !== "string")
    throw new RokuHostError("C03_ALERT", "An alert title must be a string");
  if (buttons && buttons.length > maximumButtons)
    throw new RokuHostError(
      "C03_ALERT",
      `A Roku alert shows at most ${maximumButtons} buttons; received ${buttons.length}`,
    );
  const request: AlertRequest = {
    id: ++sequence,
    title,
    message: message || undefined,
    buttons: buttons?.length ? buttons : [{ text: "OK" }],
    options,
  };
  publish([...queue, request]);
}
export const Alert = Object.freeze({ alert });

const buttonColors = { cancel: "#616161", destructive: "#d32f2f" } as const;
function AlertDialog({ request }: { request: AlertRequest }): ReactElement {
  const { buttons, options } = request;
  const cancel = buttons.find((button) => button.style === "cancel");
  const preferred =
    buttons.find((button) => button.isPreferred) ??
    buttons.find((button) => button.style !== "cancel") ??
    buttons[0];
  const close = (after?: () => void) => {
    // Resolving twice (a held key repeating) must not skip the next alert.
    if (head() !== request) return;
    publish(queue.slice(1));
    after?.();
  };
  return createElement(
    Modal,
    {
      transparent: true,
      // Back is always consumed while an alert is up. It chooses the cancel
      // button, or dismisses a cancelable alert; otherwise it does nothing.
      onRequestClose: () => {
        if (cancel) close(() => cancel.onPress?.());
        else if (options.cancelable) close(options.onDismiss);
      },
    },
    createElement(
      View,
      {
        style: {
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "rgba(0,0,0,0.6)",
        },
      },
      createElement(
        View,
        {
          accessibilityRole: "alert",
          style: {
            width: 640,
            maxWidth: "90%",
            padding: 32,
            backgroundColor: "#303030",
          },
        },
        createElement(
          Text,
          { style: { color: "white", fontSize: 28, fontWeight: "bold" } },
          request.title,
        ),
        request.message
          ? createElement(
              Text,
              { style: { color: "#d0d0d0", fontSize: 20, marginTop: 12 } },
              request.message,
            )
          : null,
        createElement(
          View,
          {
            style: {
              flexDirection: "row",
              justifyContent: "flex-end",
              marginTop: 28,
            },
          },
          ...buttons.map((button, index) =>
            createElement(
              View,
              { key: index, style: { marginLeft: index ? 12 : 0 } },
              createElement(Button, {
                title: button.text ?? "",
                color:
                  button.style && button.style !== "default"
                    ? buttonColors[button.style]
                    : undefined,
                hasTVPreferredFocus: button === preferred,
                onPress: () => close(() => button.onPress?.()),
              }),
            ),
          ),
        ),
      ),
    ),
  );
}

/** Shows the oldest pending `Alert.alert` as a focusable dialog. Rendered by
 * `mountApplication` beside the application, never by application code. */
export function AlertHost(): ReactElement | null {
  const request = useSyncExternalStore(subscribe, head);
  // A new key remounts the dialog so each alert gets its own initial focus.
  return request ? createElement(AlertDialog, { key: request.id, request }) : null;
}
