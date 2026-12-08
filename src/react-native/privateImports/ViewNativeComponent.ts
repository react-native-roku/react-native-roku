import type { NativeViewHandle } from "../nativeViewHandle";

/** `react-native/Libraries/Components/View/ViewNativeComponent`: React Native's host View, which View wraps. */
export { View as default } from "../primitives";

export const Commands = Object.freeze({
  requestTVFocus(view: Pick<NativeViewHandle, "requestTVFocus"> | null | undefined): void {
    view?.requestTVFocus?.();
  },
});
