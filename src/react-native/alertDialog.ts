import { createElement, type ReactElement } from "react";
import { Modal } from "./modal";
import { Button } from "./button";
import { Text, View } from "./primitives";
import { resolveAlert, type AlertRequest } from "./alertQueue";

const buttonColors = { cancel: "#616161", destructive: "#d32f2f" } as const;
export function AlertDialog({ request }: { request: AlertRequest }): ReactElement {
  const { buttons, options } = request;
  const cancel = buttons.find((button) => button.style === "cancel");
  const preferred =
    buttons.find((button) => button.isPreferred) ??
    buttons.find((button) => button.style !== "cancel") ??
    buttons[0];
  const close = (after?: () => void) => resolveAlert(request, after);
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
