/** The web fallback of `@react-native-firebase/app` (version 27.2.0) is what a Roku
 * build takes: `internal/nativeModule` re-exports `internal/nativeModuleWeb`, whose
 * registry holds the app module and expects the app to call `initializeApp` with real
 * options. Roku has no Firebase native services, so an app that only calls `getApp()`,
 * `getCrashlytics()` or `log()` (the way a phone app does with its `google-services`
 * file) died with "No Firebase App '[DEFAULT]' has been created".
 *
 * This correction is scoped to that one file. It does two things:
 * - `getApp()` and `getApps()` find a `[DEFAULT]` app with empty options, and the first
 *   use says once in development that Firebase native services are not available. An
 *   app that calls `initializeApp` for `[DEFAULT]` itself first keeps the library's
 *   own behavior, so nothing it set up is replaced.
 * - `@react-native-firebase/crashlytics` gets a native module that records nothing:
 *   `log`, `recordError`, `setAttribute` and the rest do nothing, no report is
 *   waiting, and no crash is recorded. Crash reporting that does nothing is an
 *   accepted loss on a TV. Nothing an app would act on is made up: services that
 *   answer from a backend (Auth, Firestore) are not given a stand-in, so a sign-in
 *   rejects with the library's own "no app" error.
 *
 * Keep the correction pinned: a different file shape is rejected, not guessed at. */
export const firebaseNativeModuleWeb =
  /[\\/]node_modules[\\/]@react-native-firebase[\\/]app[\\/]dist[\\/]module[\\/]internal[\\/]nativeModuleWeb\.js$/;

const registry = `const nativeModuleRegistry = {
  RNFBAppModule: RNFBAppModule,
  [APP_NATIVE_MODULE]: RNFBAppModule
};`;

const rokuRegistry = `// react-native-roku: Roku has no Firebase native services (build/firebase.mjs).
let rokuDefaultConfigured = false;
let rokuDefaultPending = 0;
let rokuWarned = false;
const rokuDefaultApp = () => {
  if (!rokuWarned) {
    rokuWarned = true;
    if (typeof __DEV__ !== "undefined" && __DEV__)
      console.warn(
        "RNR_FIREBASE_UNAVAILABLE",
        "Firebase native services are not available on Roku. getApp() finds an empty [DEFAULT] app, and Crashlytics records nothing. Services that need a backend, such as sign-in, reject."
      );
  }
  return {
    appConfig: { name: "[DEFAULT]", automaticResourceManagement: false, automaticDataCollectionEnabled: false },
    options: {}
  };
};
const rokuAppModule = {
  ...RNFBAppModule,
  get NATIVE_FIREBASE_APPS() {
    return rokuDefaultConfigured || rokuDefaultPending ? [] : [rokuDefaultApp()];
  },
  async initializeApp(options, appConfig) {
    if (appConfig?.name !== "[DEFAULT]") return RNFBAppModule.initializeApp(options, appConfig);
    rokuDefaultPending += 1;
    try {
      const result = await RNFBAppModule.initializeApp(options, appConfig);
      rokuDefaultConfigured = true;
      return result;
    } finally {
      rokuDefaultPending -= 1;
    }
  }
};
const rokuDone = () => Promise.resolve();
const rokuNo = () => Promise.resolve(false);
const rokuCrashlyticsModule = {
  isCrashlyticsCollectionEnabled: false,
  isErrorGenerationOnJSCrashEnabled: false,
  isCrashlyticsJavascriptExceptionHandlerChainingEnabled: false,
  checkForUnsentReports: rokuNo,
  crash() {},
  crashWithStackPromise: rokuDone,
  deleteUnsentReports: rokuDone,
  didCrashOnPreviousExecution: rokuNo,
  log() {},
  logPromise: rokuDone,
  sendUnsentReports() {},
  setAttribute: rokuDone,
  setAttributes: rokuDone,
  setUserId: rokuDone,
  recordError() {},
  recordErrorPromise: rokuDone,
  setCrashlyticsCollectionEnabled: rokuDone
};
const nativeModuleRegistry = {
  RNFBAppModule: rokuAppModule,
  [APP_NATIVE_MODULE]: rokuAppModule,
  NativeRNFBTurboCrashlytics: rokuCrashlyticsModule
};`;

let warnedDrift = false;
/**
 * The pinned web native module registry with the Roku correction. Another
 * version of the file is left as the library ships it, with one build warning:
 * the app still builds, and Firebase keeps its own web fallback (no default app).
 */
export function prepareFirebaseNativeModules(source, warn = console.warn) {
  if (
    source.split(registry).length !== 2 ||
    !source.includes("export function setReactNativeModule")
  ) {
    if (!warnedDrift) {
      warnedDrift = true;
      warn(
        "react-native-roku: this @react-native-firebase/app version is not the one its Roku correction was reviewed against; it builds unchanged, without a default Firebase app on Roku. Review the pinned React Native Firebase web native module registry before updating the Roku adapter.",
      );
    }
    return source;
  }
  return source.replace(registry, () => rokuRegistry);
}
