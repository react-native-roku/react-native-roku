import {
  Children,
  cloneElement,
  createElement,
  isValidElement,
  useCallback,
  useMemo,
  useState,
  type ReactElement,
  type ReactNode,
  type Ref,
} from "react";
import { observeNativeFocusCallback, type NativeFocusEvent } from "./focusEvents";
import type { NativeViewHandle } from "./nativeViewHandle";
import { Pressable, View, type NativePressableProps, type PressableState } from "./primitives";
import type { NativeStyle } from "./styleSheet";

// The touchables are thin wrappers over Pressable, so they share its focus,
// Select, long-press, accessibility and cleanup behavior. As in React Native
// when Platform.isTV is true, TouchableOpacity and TouchableHighlight show
// their feedback while focused (which includes while Select is held), because
// a TV remote has no touch-down state to show.

// Their focus feedback changes opacity, which a focus move does not present
// early, so they do not take the Pressable's focus presentation props.
type TouchableProps = Omit<
  NativePressableProps,
  "style" | "children" | "tvFocusPresentation" | "unstable_tvFocusPresentation"
> & {
  readonly ref?: Ref<NativeViewHandle>;
};

export interface TouchableOpacityProps extends TouchableProps {
  readonly style?: NativeStyle;
  readonly children?: ReactNode;
  /** Opacity while focused. Defaults to 0.2. */
  readonly activeOpacity?: number;
}

/** Dims its content while focused. The change is immediate; React Native
 * animates it over 150 ms. */
export function TouchableOpacity(props: TouchableOpacityProps) {
  const { activeOpacity, style, disabled, ...rest } = props;
  const inactive = disabled ?? props["aria-disabled"] ?? props.accessibilityState?.disabled;
  const dimmed = useMemo<NativeStyle>(
    () => [style, { opacity: activeOpacity ?? 0.2 }],
    [style, activeOpacity],
  );
  const paint = useCallback(
    ({ focused }: PressableState) => (focused && !inactive ? dimmed : style),
    [dimmed, style, inactive],
  );
  return createElement(Pressable, { ...rest, disabled: inactive, style: paint });
}
TouchableOpacity.displayName = "RokuTouchableOpacity";

export interface TouchableHighlightProps extends TouchableProps {
  readonly style?: NativeStyle;
  /** Exactly one child element. It receives `activeOpacity` while focused. */
  readonly children?: ReactElement<{ style?: NativeStyle }>;
  /** Opacity of the child while focused. Defaults to 0.85. */
  readonly activeOpacity?: number;
  /** Background color shown behind the child while focused. Defaults to black. */
  readonly underlayColor?: string | number;
  readonly onShowUnderlay?: () => void;
  readonly onHideUnderlay?: () => void;
}

/** Shows an underlay color and fades its single child while focused. Like
 * React Native, the underlay appears only when a press handler is set. */
export function TouchableHighlight(props: TouchableHighlightProps) {
  const {
    activeOpacity,
    underlayColor,
    onShowUnderlay,
    onHideUnderlay,
    style,
    children,
    onFocus,
    onBlur,
    ...rest
  } = props;
  const child = Children.only(children) as ReactElement<{ style?: NativeStyle }>;
  const [underlay, setUnderlay] = useState(false);
  const hasPressHandler =
    props.onPress != null ||
    props.onPressIn != null ||
    props.onPressOut != null ||
    props.onLongPress != null;
  const underlayStyle = useMemo<NativeStyle>(
    () => [style, { backgroundColor: underlayColor === undefined ? "black" : underlayColor }],
    [style, underlayColor],
  );
  const showFocus = (event: NativeFocusEvent) => {
    if (hasPressHandler) {
      setUnderlay(true);
      if (onShowUnderlay) observeNativeFocusCallback(onShowUnderlay);
    }
    return onFocus?.(event);
  };
  const hideFocus = (event: NativeFocusEvent) => {
    if (hasPressHandler) {
      setUnderlay(false);
      if (onHideUnderlay) observeNativeFocusCallback(onHideUnderlay);
    }
    return onBlur?.(event);
  };
  return createElement(
    Pressable,
    {
      ...rest,
      style: underlay ? underlayStyle : style,
      onFocus: showFocus,
      onBlur: hideFocus,
    },
    underlay
      ? cloneElement(child, { style: [child.props.style, { opacity: activeOpacity ?? 0.85 }] })
      : child,
  );
}
TouchableHighlight.displayName = "RokuTouchableHighlight";

export interface TouchableWithoutFeedbackProps extends Omit<TouchableProps, "ref" | "className"> {
  /** Exactly one child element. */
  readonly children?: ReactElement;
}

// React Native ignores these on TouchableWithoutFeedback; the child keeps its own.
const childOwnedProps = new Set(["children", "ref", "style", "className"]);

/** Makes its single child pressable without visual feedback. A View child
 * becomes the Pressable itself, so layout is unchanged. Any other child is
 * wrapped in a Pressable without a style, which sizes to its content. As in
 * React Native, it is focusable only when it has `onPress` and is enabled. */
export function TouchableWithoutFeedback(props: TouchableWithoutFeedbackProps) {
  const child = Children.only(props.children) as ReactElement;
  const overrides: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(props))
    if (value !== undefined && !childOwnedProps.has(name)) overrides[name] = value;
  overrides.focusable = props.focusable !== false && props.onPress !== undefined && !props.disabled;
  if (isValidElement(child) && child.type === View)
    return createElement(Pressable, { ...(child.props as object), ...overrides });
  return createElement(Pressable, overrides, child);
}
TouchableWithoutFeedback.displayName = "RokuTouchableWithoutFeedback";
