# react-native-roku-expo

The Roku half of the Expo SDK 58 libraries. With this package installed, the real
`expo`, `expo-constants`, `expo-linking` and the other libraries listed below from npm run on a
Roku channel built with react-native-roku. Nothing is forked or rewritten: each
library's own files are what get built. This package only supplies what each library
would get from iOS or Android code, and replaces five of the libraries' files that
cannot run without a browser `window` (listed below, with the reason for each).

This package is private for now (`"private": true`, version 0.1.0).

## Use

Install the Expo libraries you already use, plus this package and react-native-roku.
Nothing else is needed: react-native-roku reads the `react-native-roku.libraries`
section of this package's `package.json` for every library that is installed, and
registers what is there. Libraries you do not install are ignored.

## What works, library by library

Counts are from the coverage tables in `roku/<library>/coverage.ts`. Each is checked by a
test against the installed library, so a library update with a new native name fails the
test until the name is classified (works, partial or not-on-roku, with a note).

| Library (version)           | Works / partial / not on Roku | What supplies it                                                                |
| --------------------------- | ----------------------------- | ------------------------------------------------------------------------------- |
| expo-modules-core 58.2.1    | 15 / 7 / 16                   | `globalThis.expo` installed by setup; module `ExpoModulesCore`; 12 absent names |
| expo 58.1.1                 | 21 / 7 / 5                    | no native module; one replaced file                                             |
| expo-constants 58.0.16      | 10 / 6 / 14                   | `ExponentConstants`                                                             |
| expo-linking 58.0.17        | 8 / 1 / 3                     | `ExpoLinking`                                                                   |
| expo-splash-screen 58.0.15  | 6 / 1 / 1                     | `ExpoSplashScreen`                                                              |
| expo-asset 58.0.21          | 1 / 1 / 6                     | `ExpoAsset`                                                                     |
| expo-font 58.0.12           | 2 / 2 / 5                     | `ExpoFontLoader`; two replaced files                                            |
| expo-linear-gradient 58.0.4 | 3 / 2 / 2                     | view `ViewManagerAdapter_ExpoLinearGradient`; one replaced file                 |
| expo-secure-store 58.0.3    | 3 / 2 / 9                     | `ExpoSecureStore`                                                               |
| expo-web-browser 58.1.0     | 2 / 5 / 5                     | `ExpoWebBrowser`                                                                |
| expo-status-bar 58.0.5      | 3 / 0 / 4                     | `ExpoStatusBar` declared absent                                                 |
| expo-crypto 58.0.9          | 3 / 6 / 18                    | `ExpoCrypto`, `ExpoCryptoAES` (refuses)                                         |

Not done yet: `expo-image`.

### What does not work

- Nothing that needs a phone's hardware or system: biometric prompts, a browser, a
  status bar, a restart. `expo-secure-store` with `requireAuthentication` throws
  `ERR_UNAVAILABLE`, and so do its synchronous methods (the registry is asynchronous, so a synchronous read would have to answer "not found" for a value that is there). Its values are kept in the channel's registry, not in an encrypted store.
- `expo-web-browser`: `openBrowserAsync` resolves `{ type: "cancel" }` and warns once;
  `openAuthSessionAsync` rejects with `ERR_WEB_BROWSER_UNAVAILABLE`. There is no browser.
- `expo-constants`: `Constants.deviceName` is "Roku" (no model name service);
  `systemFonts` is empty; `getWebViewUserAgentAsync` resolves null.
- `expo-asset`: images are packaged, so `downloadAsync` answers the address it was given.
  An `http(s)` asset's `localUri` is the remote address, not a file.
- `expo-font`: `getLoadedFonts` only lists families registered in this session
  (Roku cannot list families). A font with several faces registers the regular face only,
  with one warning. There is no `unloadAsync`, as on iOS and Android.
- `expo-linear-gradient`: `dither` is ignored. Below Roku OS 16 the gradient is a flat fill
  of the average colour (react-native-roku's gradient does this).
- `expo-crypto`: only SHA-1 and SHA-256 digests; SHA-384, SHA-512 and MD2/MD4/MD5 reject with `ERR_UNAVAILABLE`. There are no synchronous digests. There is no AES: `ExpoCryptoAES` exists only so the library loads, and every AES call rejects or throws `ERR_UNAVAILABLE`. In a development build the library itself fills `getRandomBytes` with `Math.random` when `global.nativeCallSyncHook` is missing, which it is on Roku; this is not secure, and production builds use the device's random port.
- `expo-status-bar`: there is no status bar. The library runs; `ExpoStatusBar` is declared absent, so its optional calls are skipped.
- `expo-modules-core`: `reloadAppAsync` and `installOnUIRuntime` warn once and do nothing;
  `SharedObject.release()` does nothing.

### Names nobody supports

`requireNativeModule("Name")` for a name that no companion registered does not crash
(rule 1: degrade and warn). It returns a stand-in: a lowercase property read gives a
function, and the first use of the name warns once. A method answers the way a device
without the feature would: `...Async` methods resolve `undefined`, permission
methods resolve `denied`, `is/has/supports...Async` resolve `false`, and a method that
asks for protection (authenticate, encrypt, verify, sign...) rejects with `ERR_UNAVAILABLE`
(or throws, if it is not async), because an app would act on a made-up success. The
exception is the 12 names Expo libraries probe to ask "am I running here?" (`ExpoGo`,
`ExpoUpdates`, `EXDevLauncher`, `ExpoStatusBar` and so on, listed in
`roku/expo-modules-core/modules.ts` and as `null` in `package.json`).
For these, `requireOptionalNativeModule` returns `null`, as the libraries expect, and
a test fails if an installed Expo library probes a name that is not on the list.

## Files this package replaces

Each is a `files` entry in `package.json`. Each reason is in its row. (`expo-modules-core`'s `build/Platform` is not replaced: react-native-roku's bundlers define `process.env.EXPO_OS` as "roku", which is all it needs.)

| Library              | File replaced                       | Why                                                                                                                                                                          |
| -------------------- | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| expo                 | `build/async-require/messageSocket` | The browser's dev-server socket. It throws at import (no `window.location`). Replaced with an empty file.                                                                    |
| expo-modules-core    | `build/ts-declarations/global`      | A type-only file: it imports names from four empty files, which React Native's bundler lets through and esbuild rejects ("No matching export"). Replaced with an empty file. |
| expo-font            | `build/ExpoFontLoader`              | The library's file is the web version and reads `window`; this one takes the module this package registered.                                                                 |
| expo-font            | `build/FontHooks`                   | Without `window`, `useFonts` is the server-rendering one and returns `true` before the fonts load. This is the library's own native version.                                 |
| expo-linear-gradient | `build/NativeLinearGradient`        | Asks for the native view `ViewManagerAdapter_ExpoLinearGradient`, which this package registers.                                                                              |

`"nativeFiles": false` is set for `expo` and `expo-asset`. react-native-roku normally
prefers a library's `.native.js` file. For these two it must use the plain file:

- `expo`: `winter/runtime.native.js` replaces `fetch` with expo's own, which asks for a
  native module `ExpoFetchModule` that this package does not provide, and it throws at
  start if `globalThis.Headers` is missing. The plain `winter/runtime.js` leaves
  `fetch` to react-native-roku. (A test checks both files.)
- `expo-asset`: `AssetSourceResolver.native.js` and `resolveAssetSource.native.js` take
  react-native's own asset resolver (`react-native/unstable-internals-do-not-use`,
  `Image.resolveAssetSource`). The plain files are the library's own resolver, built
  on `PixelRatio`, which react-native-roku provides, so the asset address is worked out
  by the same code on every platform. (A test checks both files.)

`"appManifest": true` is set on the `expo-constants` section: its module reads
`platform.appManifest` (the app's `app.json` or `app.config.js`), which is only bundled when a
section says so.

## Names this package calls on `platform`

react-native-roku passes `platform` to each module. This package uses `platform.storage`,
`platform.viewHandle`, `platform.appManifest`, `platform.linking` (`current`,
`subscribe`), `platform.launch` (`hold`, `release`) and `platform.fonts`
(`registerPackaged`, `has`). Packaged fonts are registered with the face name
`"rnr-font:" + uri`. Each file declares the slice it uses as a local type.

## Tests

```
pnpm --filter react-native-roku-expo test
```

The tests read the real libraries and fail, not skip, when they are not found. They look in
`node_modules` above the working folder or the test file; set `EXPO_NODE_MODULES` to a
`node_modules` folder that holds them, or `<LIBRARY>_DIR` (for example
`EXPO_MODULES_CORE_DIR`) for one library. The tests run `.ts` files with Node's type
stripping, so the code uses only erasable TypeScript.
