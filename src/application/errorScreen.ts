import { createElement, type ReactElement } from "react";
import { Pressable, Text, View } from "../react-native/primitives";

declare const __DEV__: boolean;

/** The `C04_FONT_FACE`-style code a host error carries, if any. */
export function errorCode(error: Error): string | undefined {
  return /\b([A-Z][A-Z0-9]*_[A-Z0-9_]+)\b/.exec(error.message)?.[1];
}

/**
 * What the app shows instead of a blank screen after an uncaught render or
 * native error, like React Native's error screen. Development builds show the
 * message; production builds show only the error code. Select reloads the
 * app; Back closes it as on any root screen.
 */
export function RokuErrorScreen({
  error,
  onReload,
}: {
  readonly error: Error;
  readonly onReload: () => void;
}): ReactElement {
  const development = typeof __DEV__ !== "undefined" && __DEV__;
  const code = errorCode(error);
  return createElement(
    View,
    {
      accessibilityRole: "alert",
      style: {
        position: "absolute",
        left: 0,
        top: 0,
        right: 0,
        bottom: 0,
        padding: 96,
        backgroundColor: development ? "#7a1212" : "#16161a",
      },
    },
    createElement(
      Text,
      { style: { color: "white", fontSize: 44, marginBottom: 24 } },
      development ? "Render error" : "Something went wrong",
    ),
    development
      ? createElement(
          Text,
          { numberOfLines: 12, style: { color: "white", fontSize: 26, marginBottom: 32 } },
          error.message,
        )
      : code
        ? createElement(
            Text,
            { style: { color: "#c8c8c8", fontSize: 26, marginBottom: 32 } },
            `Error ${code}`,
          )
        : null,
    createElement(
      Pressable,
      {
        nativeID: "roku-error-reload",
        hasTVPreferredFocus: true,
        onPress: onReload,
        style: ({ focused }: { focused: boolean }) => ({
          alignSelf: "flex-start",
          paddingVertical: 16,
          paddingHorizontal: 40,
          backgroundColor: focused ? "#2a6df4" : "#ffffff33",
        }),
      },
      createElement(Text, { style: { fontSize: 28, color: "white" } }, "Reload"),
    ),
    createElement(
      Text,
      { style: { color: "#c8c8c8", fontSize: 22, marginTop: 24 } },
      development
        ? "The device console (port 8085) has the details. Press Back to close the app."
        : "Press Back to close the app.",
    ),
  );
}
