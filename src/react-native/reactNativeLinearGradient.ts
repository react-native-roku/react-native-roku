import { createElement, forwardRef } from "react";
import { LinearGradient as NativeLinearGradient, type LinearGradientProps } from "./linearGradient";
import type { NativeViewHandle } from "./nativeViewHandle";
import { angleToPoints } from "../graphics/gradientAngle";

/**
 * `react-native-linear-gradient` on Roku: the same native gradient as the
 * `expo-linear-gradient` adapter, with this library's default export and its
 * `useAngle`, `angle` and `angleCenter` props.
 */
export interface ReactNativeLinearGradientProps extends LinearGradientProps {
  /** Use `angle` instead of `start` and `end`. */
  readonly useAngle?: boolean;
  /** Degrees: 0 runs bottom to top, 90 left to right. Default 45. */
  readonly angle?: number;
  /** The point the angle turns around, in the view's unit square. Default the center. */
  readonly angleCenter?: { readonly x: number; readonly y: number };
}

const LinearGradient = forwardRef<NativeViewHandle, ReactNativeLinearGradientProps>(
  ({ useAngle, angle, angleCenter, ...props }, ref) =>
    createElement(NativeLinearGradient, {
      ...props,
      ...(useAngle ? angleToPoints(angle ?? 45, angleCenter) : {}),
      ref,
    }),
);
LinearGradient.displayName = "LinearGradient";

export default LinearGradient;

export * from "../compatibility/reactNativeLinearGradient";
