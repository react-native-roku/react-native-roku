import { createElement, forwardRef, type ComponentType, type ReactNode } from "react";
import { degraded } from "../host/degrade";
import type { NativeViewHandle } from "./nativeViewHandle";
import { View } from "./primitives";

/**
 * What to do about a library's Android or iOS part, which Roku cannot load.
 * Used in the one development warning the fallbacks below give.
 */
export const nativeLibraryAdvice =
  'It belongs to a library with Android or iOS code and no Roku adapter. Give Roku its own version: map the library to a file in roku.config.json "modules", or use a .roku.tsx file next to the importing file.';

/**
 * The component `requireNativeComponent`, `codegenNativeComponent` and
 * `NativeComponentRegistry` give for a native view Roku has no view manager
 * for. It draws its children in a View, so the screen around it still works,
 * and says once in development which native component is missing.
 */
export function unknownNativeComponent(name: string) {
  const component = forwardRef<
    NativeViewHandle,
    { readonly children?: ReactNode; readonly style?: unknown }
  >((props, ref) => {
    degraded(
      "C03_NATIVE_COMPONENT",
      `Native component ${name} has no Roku view manager, so it draws nothing of its own and only its children. ${nativeLibraryAdvice}`,
      `C03_NATIVE_COMPONENT:${name}`,
    );
    return createElement(View, { ref, style: props.style as never }, props.children);
  });
  component.displayName = name;
  return component;
}

/**
 * Where a native component that an installed library registered is found. It stays
 * empty, and costs nothing, until `react-native-roku/native` is bundled and
 * installs `find`.
 */
export const registeredNativeComponents: { find?(name: string): ComponentType<any> | undefined } =
  {};

/**
 * The component for a native view name: the one an installed library registered,
 * otherwise the fallback that draws its children.
 */
export function nativeComponentFor(name: string): ReturnType<typeof unknownNativeComponent> {
  return (registeredNativeComponents.find?.(name) ?? unknownNativeComponent(name)) as ReturnType<
    typeof unknownNativeComponent
  >;
}
