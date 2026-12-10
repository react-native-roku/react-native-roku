/**
 * Roku implementation of the `ExpoLinearGradient` native view.
 *
 * expo-linear-gradient's LinearGradient.js renders this view with the props of
 * ios/LinearGradientModule.swift (`colors`, `startPoint`, `endPoint`, `locations`)
 * and the usual View props and children. It is drawn by react-native-roku's
 * gradient, which paints through Roku's OpenGL Effect node (OS 16 and newer; on an older
 * device the view is filled with the average of the gradient's colors, and says so).
 */
import { createElement, forwardRef } from "react";
import { LinearGradient } from "react-native-roku/linear-gradient";
import { toRokuGradientProps, type NativeGradientProps } from "./gradientProps.ts";

export default function createExpoLinearGradient() {
  const ExpoLinearGradient = forwardRef<unknown, NativeGradientProps>(
    function ExpoLinearGradient(props, ref) {
      // The gradient's own props are typed for its React Native surface; the view props pass through.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return createElement(LinearGradient as any, { ...toRokuGradientProps(props), ref });
    },
  );
  return ExpoLinearGradient;
}
