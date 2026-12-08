/** Where the app runs. A Roku channel is a bare build, with no Expo Go or store client. */
export enum ExecutionEnvironment {
  Bare = "bare",
  Standalone = "standalone",
  StoreClient = "storeClient",
}
/** Who owns the app; a Roku channel has no owner other than itself. */
export enum AppOwnership {
  Expo = "expo",
}

/** This package's authored manifest metadata; no Expo native container is present. */
export default Object.freeze({
  executionEnvironment: ExecutionEnvironment.Bare,
  nativeAppVersion: "0.1.0",
  nativeBuildVersion: "0",
  expoConfig: Object.freeze({
    name: "React Native Roku",
    version: "0.1.0",
    extra: Object.freeze({}),
  }),
  appOwnership: null,
});

export * from "../compatibility/expoConstants";
