import { fileURLToPath } from "node:url";

/**
 * Private React Native imports that popular libraries make, and the file in
 * this package that stands in for each. Fabric-style libraries import
 * `codegenNativeComponent` from React Native's internals; an adapter here lets
 * them load and follow Rule 1 (docs/failure-policy.md): an unknown native
 * component draws its children, with one development warning.
 *
 * Any other `react-native/...` import still fails the build and names the
 * import, so a missing adapter is visible.
 */
const adapters = Object.freeze({
  "react-native/tvos-types.d": "tvosTypes.ts",
  "react-native/tvos-types.d.ts": "tvosTypes.ts",
  "react-native/Libraries/Utilities/codegenNativeComponent": "codegenNativeComponent.ts",
  "react-native/Libraries/Utilities/codegenNativeCommands": "codegenNativeCommands.ts",
  // react-native-screens DebugContainer imports the root view, tag context and optional wrapper.
  "react-native/Libraries/ReactNative/AppContainer": "AppContainer.ts",
  "react-native/Libraries/ReactNative/requireNativeComponent": "requireNativeComponent.ts",
  "react-native/Libraries/Image/resolveAssetSource": "resolveAssetSource.ts",
  "react-native/Libraries/StyleSheet/processColor": "processColor.ts",
  "react-native/Libraries/StyleSheet/flattenStyle": "flattenStyle.ts",
  "react-native/Libraries/Utilities/Platform": "Platform.ts",
  // Metro generates color attributes for react-native-screens. expo-router reads fontFamily.
  "react-native/Libraries/Components/View/ReactNativeStyleAttributes":
    "ReactNativeStyleAttributes.ts",
  // Metro generates command dispatch for react-native-screens SearchBar and stack headers.
  "react-native/Libraries/ReactNative/RendererProxy": "RendererProxy.ts",
  // react-native-gesture-handler registers direct events and imports a touch debug overlay.
  "react-native/Libraries/Renderer/shims/ReactNativeViewConfigRegistry":
    "ReactNativeViewConfigRegistry.ts",
  "react-native/Libraries/Pressability/PressabilityDebug": "PressabilityDebug.ts",
  // Its optional Fabric view-flattening check resolves a host ref and reads the Fabric handle.
  "react-native/Libraries/Renderer/shims/ReactFabric": "ReactFabric.ts",
  "react-native/Libraries/ReactNative/ReactFabricPublicInstance/ReactFabricPublicInstance":
    "ReactFabricPublicInstance.ts",
  "react-native/Libraries/Components/View/ViewNativeComponent": "ViewNativeComponent.ts",
  "react-native/Libraries/Text/TextNativeComponent": "TextNativeComponent.ts",
  "react-native/Libraries/Utilities/binaryToBase64": "binaryToBase64.ts",
  "react-native/Libraries/NativeComponent/NativeComponentRegistry": "NativeComponentRegistry.ts",
  "react-native/Libraries/NativeComponent/ViewConfigIgnore": "ViewConfigIgnore.ts",
  "react-native/Libraries/vendor/emitter/EventEmitter": "EventEmitter.ts",
  "react-native/Libraries/Core/ExceptionsManager": "ExceptionsManager.ts",
  "react-native/Libraries/Core/Devtools/parseErrorStack": "parseErrorStack.ts",
  "react-native/Libraries/Core/Devtools/symbolicateStackTrace": "symbolicateStackTrace.ts",
  "react-native/Libraries/Core/Devtools/getDevServer": "getDevServer.ts",
  "react-native/Libraries/Core/Devtools/openURLInBrowser": "openURLInBrowser.ts",
  "react-native/Libraries/BatchedBridge/BatchedBridge": "BatchedBridge.ts",
  "react-native/Libraries/Promise": "Promise.ts",
  "react-native/Libraries/NewAppScreen": "newAppScreenColors.ts",
  "react-native/Libraries/Utilities/PolyfillFunctions": "PolyfillFunctions.ts",
  "react-native/package.json": "reactNativePackage.ts",
  "react-native/Libraries/Components/TextInput/TextInputState": "TextInputState.ts",
  "react-native/Libraries/Components/TV/TVEventHandler": "TVEventHandler.ts",
});

export const privateImportAdapters = adapters;

/** The adapter file for a private React Native import, or null. A `.js` ending and `/index` are ignored. */
export function resolvePrivateImport(specifier) {
  const name = specifier.replace(/\.js$/, "").replace(/\/index$/, "");
  const file = Object.hasOwn(adapters, name) ? adapters[name] : undefined;
  return file
    ? fileURLToPath(new URL(`../src/react-native/privateImports/${file}`, import.meta.url))
    : null;
}
