import { createElement, forwardRef, useRef, useImperativeHandle } from "react";
import type { NativeViewHandle } from "./nativeViewHandle";
import { View, type NativeElementProps, type NativeRemotePressHandlers } from "./primitives";
import type { NativeStyle } from "./styleSheet";

export interface KeyboardAvoidingViewProps extends NativeElementProps, NativeRemotePressHandlers {
  readonly behavior?: "height" | "position" | "padding";
  readonly contentContainerStyle?: NativeStyle;
  readonly keyboardVerticalOffset?: number;
  readonly enabled?: boolean;
}

/** Roku's on-screen keyboard is a separate dialog that never covers the app's
 * views, so there is nothing to avoid. The keyboard props are accepted and
 * ignored, and this renders as an ordinary View. */
export const KeyboardAvoidingView = forwardRef<NativeViewHandle, KeyboardAvoidingViewProps>(
  (props, ref) => {
    const {
      behavior: _behavior,
      contentContainerStyle: _contentContainerStyle,
      keyboardVerticalOffset: _keyboardVerticalOffset,
      enabled: _enabled,
      ...view
    } = props;
    const viewRef = useRef<NativeViewHandle>(null);
    useImperativeHandle(ref, () => Object.assign(viewRef.current!, { viewRef }));
    return createElement(View, { ...view, ref: viewRef });
  },
);
KeyboardAvoidingView.displayName = "RokuKeyboardAvoidingView";
