import { createElement, forwardRef } from "react";
import { RokuHostError } from "../scene/sceneGraph.types";
import type { NativeViewHandle } from "./nativeViewHandle";
import { Pressable, Text, View, type NativePressableProps } from "./primitives";

type PressEvent = Parameters<NonNullable<NativePressableProps["onPress"]>>[0];
export interface ButtonProps extends Pick<
  NativePressableProps,
  | "disabled"
  | "hasTVPreferredFocus"
  | "nextFocusUp"
  | "nextFocusDown"
  | "nextFocusLeft"
  | "nextFocusRight"
  | "testID"
  | "accessible"
  | "accessibilityLabel"
  | "accessibilityHint"
  | "accessibilityState"
  | "aria-label"
  | "aria-busy"
  | "aria-checked"
  | "aria-disabled"
  | "aria-expanded"
  | "aria-selected"
  | "importantForAccessibility"
> {
  /** Text shown inside the button. */
  readonly title: string;
  readonly onPress?: (event: PressEvent) => unknown;
  /** Background color of the button, as on Android. */
  readonly color?: string | number | null;
  /** Accepted for upstream compatibility; Roku has no touch sound to disable. */
  readonly touchSoundDisabled?: boolean | null;
}

const enabled = { background: "#2196F3", text: "white" },
  disabledColors = { background: "#dfdfdf", text: "#a1a1a1" };

/** Upstream Android look (filled button, medium-weight label) plus a focus
 * ring. A TV has no pointer, so focus is the only affordance for "this will
 * respond"; the border is always laid out so focusing never shifts siblings. */
export const Button = forwardRef<NativeViewHandle, ButtonProps>((props, ref) => {
  const { title, color, onPress, touchSoundDisabled: _sound, ...rest } = props;
  if (typeof title !== "string")
    throw new RokuHostError("C03_BUTTON_TITLE", "The title prop of a Button must be a string");
  const disabled = props.disabled ?? props["aria-disabled"] ?? props.accessibilityState?.disabled;
  return createElement(
    Pressable,
    {
      ...rest,
      ref,
      disabled,
      accessibilityRole: "button",
      onPress: onPress ? (event: PressEvent) => void onPress(event) : undefined,
      // The pressable's own box stays transparent; the ring wraps the button.
      style: ({ focused }: { focused: boolean }) => ({
        borderWidth: 3,
        borderColor: focused && !disabled ? "white" : "transparent",
      }),
    },
    createElement(
      View,
      {
        style: {
          backgroundColor: disabled ? disabledColors.background : (color ?? enabled.background),
        },
      },
      createElement(
        Text,
        {
          style: {
            color: disabled ? disabledColors.text : enabled.text,
            fontSize: 20,
            fontWeight: "500",
            textAlign: "center",
            marginHorizontal: 16,
            marginVertical: 8,
          },
        },
        title,
      ),
    ),
  );
});
Button.displayName = "RokuButton";
