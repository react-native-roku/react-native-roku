import type {
  ComponentPropsWithoutRef,
  ForwardRefExoticComponent,
  PropsWithoutRef,
  RefAttributes,
} from "react";
import { degraded } from "../host/degrade";
import type { NativeViewHandle } from "./nativeViewHandle";
import {
  nativeComponentFor,
  nativeLibraryAdvice,
  type unknownNativeComponent,
} from "./nativeComponentFallback";

/**
 * The registration side of React Native's native-module machinery. A Roku host
 * has no native view managers or callable JavaScript modules, so a native
 * component draws its children (see `unknownNativeComponent`), its commands are
 * dropped and a callable module is never called. Each says once in development
 * what is missing; none throws.
 */
export function codegenNativeComponent<
  Props extends object = ComponentPropsWithoutRef<ReturnType<typeof unknownNativeComponent>>,
>(
  name?: string,
  options?: object,
): ForwardRefExoticComponent<PropsWithoutRef<Props> & RefAttributes<NativeViewHandle>>;
export function codegenNativeComponent(name?: string, _options?: object): unknown {
  return nativeComponentFor(name ?? "codegenNativeComponent");
}
/** Every command is dropped, because no native view receives it. */
export function codegenNativeCommands<T extends object>(options?: {
  readonly supportedCommands?: readonly string[];
}): { readonly [K in keyof T]: (...args: unknown[]) => void } {
  const commands: Record<string, (...args: unknown[]) => void> = {};
  for (const name of options?.supportedCommands ?? [])
    commands[name] = () =>
      degraded(
        "C03_NATIVE_COMPONENT",
        `Native command ${name} has no Roku view to receive it and is dropped.`,
        `C03_NATIVE_COMMAND:${name}`,
      );
  return commands as never;
}
/** Nothing on Roku calls a registered JavaScript module, so registering one only says so. */
export function registerCallableModule(name?: string, _module?: unknown): void {
  degraded(
    "C03_NATIVE_MODULE",
    `registerCallableModule(${JSON.stringify(name)}) needs a native caller, and the Roku host has none, so the module is never called. ${nativeLibraryAdvice}`,
  );
}
export const NativeComponentRegistry = Object.freeze({
  get: (name?: string, _viewConfigProvider?: unknown) =>
    nativeComponentFor(name ?? "NativeComponentRegistry.get"),
  getWithFallback_DEPRECATED: (name?: string, _viewConfigProvider?: unknown) =>
    nativeComponentFor(name ?? "NativeComponentRegistry.getWithFallback_DEPRECATED"),
  setRuntimeConfigProvider: (_provider?: unknown): void => undefined,
  unstable_hasStaticViewConfig: (_name?: string): boolean => false,
});
