import { NativeComponentRegistry } from "../nativeRegistry";

/**
 * `react-native/Libraries/NativeComponent/NativeComponentRegistry`: libraries
 * with their own view configs (mmkv, quick-crypto, iap, slider, Sentry's
 * replay mask) look a native component up here. Roku has no view managers, so
 * each lookup gives the component that draws its children.
 */
export const get = NativeComponentRegistry.get;
export const getWithFallback_DEPRECATED = NativeComponentRegistry.getWithFallback_DEPRECATED;
export const setRuntimeConfigProvider = NativeComponentRegistry.setRuntimeConfigProvider;
export const unstable_hasStaticViewConfig = NativeComponentRegistry.unstable_hasStaticViewConfig;
export default NativeComponentRegistry;
