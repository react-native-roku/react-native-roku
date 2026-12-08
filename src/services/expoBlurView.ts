import { createElement, forwardRef, type ComponentProps } from "react";
import { degraded } from "../host/degrade";
import { View } from "../react-native/primitives";
import type { NativeViewHandle } from "../react-native/nativeViewHandle";

type BlurProps = ComponentProps<typeof View> & { tint?: string; intensity?: number };

// Grayscale and maximum alpha of the matching Expo web tint. Roku can paint
// the overlay while the underlying scene continues to update.
const tints: Readonly<Record<string, readonly [number, number]>> = {
  default: [255, 0.3],
  prominent: [255, 0.3],
  systemMaterial: [255, 0.3],
  dark: [25, 0.78],
  systemMaterialDark: [25, 0.78],
  light: [249, 0.78],
  extraLight: [249, 0.78],
  systemMaterialLight: [249, 0.78],
  systemUltraThinMaterialLight: [249, 0.78],
  systemThickMaterialLight: [249, 0.78],
  regular: [179, 0.82],
  systemThinMaterial: [199, 0.97],
  systemChromeMaterial: [255, 0.75],
  systemChromeMaterialLight: [255, 0.97],
  systemUltraThinMaterial: [191, 0.44],
  systemThickMaterial: [191, 0.44],
  systemThickMaterialDark: [37, 0.9],
  systemThinMaterialDark: [37, 0.7],
  systemUltraThinMaterialDark: [37, 0.55],
  systemChromeMaterialDark: [0, 0.75],
  systemThinMaterialLight: [199, 0.78],
};

/** Preserve the wrapper's size, shape, accessibility and children. */
export const ExpoBlurView = forwardRef<NativeViewHandle, BlurProps>(
  ({ tint = "default", intensity = 50, style, ...props }, ref) => {
    degraded("C32_PLATFORM_API", "Expo BlurView draws a translucent tint on Roku.", "expo-blur");
    const [gray, alpha] = Object.hasOwn(tints, tint) ? tints[tint]! : tints.default!;
    const strength = Math.min(100, Math.max(0, Number.isFinite(intensity) ? intensity : 50)) / 100;
    const backgroundColor = `rgba(${gray},${gray},${gray},${alpha * strength})`;
    return createElement(View, { ...props, ref, style: [style, { backgroundColor }] });
  },
);
ExpoBlurView.displayName = "ExpoBlurView";
