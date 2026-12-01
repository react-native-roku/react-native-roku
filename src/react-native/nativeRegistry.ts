import { RokuHostError } from "../scene/sceneGraph.types";
import { nativeLibraryAdvice } from "./nativeModules";

/**
 * The registration side of React Native's native-module machinery. A Roku host
 * has no native view managers or callable JavaScript modules, so they fail
 * like `requireNativeComponent` and `TurboModuleRegistry.getEnforcing` do: the
 * import works, using them throws with the advice for libraries that need
 * Android or iOS code.
 */
const component = (name: string): never => {
  throw new RokuHostError(
    "C03_NATIVE_COMPONENT",
    `${name} needs a native view manager, and the Roku host has none. ${nativeLibraryAdvice}`,
  );
};

export function codegenNativeComponent(_name?: string, _options?: object): never {
  return component("codegenNativeComponent");
}
export function codegenNativeCommands(_options?: object): never {
  return component("codegenNativeCommands");
}
export function registerCallableModule(_name?: string, _module?: unknown): never {
  throw new RokuHostError(
    "C03_NATIVE_MODULE",
    `registerCallableModule needs a native caller, and the Roku host has none. ${nativeLibraryAdvice}`,
  );
}
export const NativeComponentRegistry = Object.freeze({
  get: (_name?: string, _viewConfigProvider?: unknown): never =>
    component("NativeComponentRegistry.get"),
  getWithFallback_DEPRECATED: (_name?: string, _viewConfigProvider?: unknown): never =>
    component("NativeComponentRegistry.getWithFallback_DEPRECATED"),
  setRuntimeConfigProvider: (_provider?: unknown): never =>
    component("NativeComponentRegistry.setRuntimeConfigProvider"),
  unstable_hasStaticViewConfig: (_name?: string): never =>
    component("NativeComponentRegistry.unstable_hasStaticViewConfig"),
});
