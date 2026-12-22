import { fileURLToPath } from "node:url";

// Historical factories exercised only in renderer regression tests.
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
  file: fileURLToPath(new URL(`./builtInModules/${item.name}.ts`, import.meta.url)),
}));
