import {
  createElement,
  forwardRef,
  type ComponentType,
  type ReactNode,
  type RefAttributes,
} from "react";
import { ScrollView, type ScrollViewHandle, type ScrollViewProps } from "./scrollView";

export { KeyboardAvoidingView } from "./keyboardAvoidingView";
export type { KeyboardAvoidingViewProps } from "./keyboardAvoidingView";

export interface KeyboardProviderProps {
  readonly children: ReactNode;
  readonly enabled?: boolean;
  readonly statusBarTranslucent?: boolean;
  readonly navigationBarTranslucent?: boolean;
  readonly preserveEdgeToEdge?: boolean;
  readonly preload?: boolean;
}

export interface KeyboardAwareScrollViewProps extends ScrollViewProps {
  readonly enabled?: boolean;
  readonly bottomOffset?: number;
  readonly disableScrollOnKeyboardHide?: boolean;
  readonly extraKeyboardSpace?: number;
  readonly ScrollViewComponent?: ComponentType<ScrollViewProps & RefAttributes<ScrollViewHandle>>;
}

// Roku opens a system text-entry dialog that leaves the application viewport unchanged.
export function KeyboardProvider({ children }: KeyboardProviderProps) {
  return children;
}

export const KeyboardAwareScrollView = forwardRef<ScrollViewHandle, KeyboardAwareScrollViewProps>(
  (
    {
      enabled: _enabled,
      bottomOffset: _bottomOffset,
      disableScrollOnKeyboardHide: _disableScrollOnKeyboardHide,
      extraKeyboardSpace: _extraKeyboardSpace,
      ScrollViewComponent = ScrollView,
      ...scrollProps
    },
    ref,
  ) => createElement(ScrollViewComponent, { ...scrollProps, ...(ref ? { ref } : {}) }),
);
KeyboardAwareScrollView.displayName = "RokuKeyboardAwareScrollView";

export * from "../compatibility/keyboardController";
