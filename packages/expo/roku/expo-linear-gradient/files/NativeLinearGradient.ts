/**
 * Replaces expo-linear-gradient/build/NativeLinearGradient.js.
 *
 * Why: the library has `NativeLinearGradient.ios.js` and `.android.js`, which ask for the
 * native view, and a plain `NativeLinearGradient.js`, which is the "not available on this
 * platform" shim: it warns "LinearGradient is not available on this platform" and renders
 * an empty View. Roku is neither iOS nor Android, so the shim is the file it gets. This
 * file is what `NativeLinearGradient.ios.js` does, asking for the same view name the
 * library's own `requireNativeView('ExpoLinearGradient')` asks for
 * (see expo-modules-core/src/NativeViewManagerAdapter.native.tsx).
 */
import { requireNativeComponent } from "react-native";

const NativeLinearGradient = requireNativeComponent("ViewManagerAdapter_ExpoLinearGradient");

export default NativeLinearGradient;
