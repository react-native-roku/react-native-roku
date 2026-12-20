import { fileURLToPath } from "node:url";

/**
 * The native modules this package supplies for libraries it supports. A module is
 * in an app's bundle only when the app has one of its libraries installed
 * (build/libraryNativeModules.mjs reads this list).
 *
 * `name` is the native module's name. `packages` are the npm packages whose
 * presence includes it; the first one is the name the runtime warning gives
 * (src/react-native/nativeModuleStubs.ts). The module is built by the default
 * export of `src/builtInModules/<name>.ts`.
 *
 * The scoped `@react-native-vector-icons/*` packages are not listed: they ask for
 * a module named `VectorIcons` (in `@react-native-vector-icons/get-image`), not
 * `RNVectorIcons`.
 */
export const builtInNativeModules = [
  { name: "AmplitudeReactNative", packages: ["@amplitude/analytics-react-native"] },
  { name: "AmplitudeReactNativeConnectivity", packages: ["@amplitude/analytics-react-native"] },
  { name: "AnalyticsReactNative", packages: ["@segment/analytics-react-native"] },
  { name: "RNEncryptedStorage", packages: ["react-native-encrypted-storage"] },
  { name: "RNFSManager", packages: ["react-native-fs"] },
  { name: "RNKeychainManager", packages: ["react-native-keychain"] },
  { name: "RNPurchases", packages: ["react-native-purchases"] },
  { name: "RNVectorIcons", packages: ["react-native-vector-icons"] },
  { name: "Sovran", packages: ["@segment/sovran-react-native"] },
  { name: "TrackPlayerModule", packages: ["react-native-track-player"] },
].map((item) => ({
  ...item,
  file: fileURLToPath(new URL(`../src/builtInModules/${item.name}.ts`, import.meta.url)),
}));
