# react-native-roku-expo

The Roku half of the Expo SDK 58 libraries. With this package installed, the real
`expo`, `expo-constants`, `expo-linking` and the other libraries listed below from npm run on a
Roku channel built with react-native-roku. Nothing is forked or rewritten: each
library's own files are what get built. This package only supplies what each library
would get from iOS or Android code, and replaces six of the libraries' files that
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

| Library              | Version | Works | Partial | Not on Roku |
| -------------------- | ------- | ----- | ------- | ----------- |
| expo-modules-core    | 58.2.1  | 15    | 7       | 16          |
| expo                 | 58.1.1  | 21    | 7       | 5           |
| expo-constants       | 58.0.16 | 10    | 6       | 14          |
| expo-linking         | 58.0.17 | 8     | 1       | 3           |
| expo-splash-screen   | 58.0.15 | 6     | 1       | 1           |
| expo-asset           | 58.0.21 | 1     | 1       | 6           |
| expo-font            | 58.0.12 | 2     | 2       | 5           |
| expo-linear-gradient | 58.0.4  | 3     | 2       | 2           |
| expo-secure-store    | 58.0.3  | 3     | 2       | 9           |
| expo-web-browser     | 58.1.0  | 2     | 5       | 5           |
| expo-status-bar      | 58.0.5  | 3     | 0       | 4           |

Not done yet: `expo-crypto` and `expo-image`.

### What does not work

- Nothing that needs a phone's hardware or system: biometric prompts, a browser, a
  status bar, a restart. `expo-secure-store` with `requireAuthentication` throws
  `ERR_UNAVAILABLE`, and so do its synchronous methods (Roku has no synchronous
  storage call). Its values are kept in the channel's registry, not in an encrypted store.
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

Each is a `files` entry in `package.json`. Four exist because the library picks its code with
`typeof window` and react-native-roku hides `window`; the other two are noted in their rows.

| Library              | File replaced                       | Why                                                                                                                                                                          |
| -------------------- | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| expo-modules-core    | `build/Platform`                    | Without `window` it reads `process.env.EXPO_OS`, which a Roku build does not set, so `Platform.select` returns `undefined`.                                                  |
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
  `fetch` to react-native-roku. The same rule picks the plain `async-require`
  and `utils` files, which are the browser versions (they need `window` or a dev server).
- `expo-asset`: `AssetSourceResolver.native.js` and `resolveAssetSource.native.js` take
  react-native's own asset resolver (`react-native/unstable-internals-do-not-use`,
  `Image.resolveAssetSource`). The plain files are the library's own resolver, built
  on `PixelRatio`, which react-native-roku provides, so the asset address is worked out
  by the same code on every platform.

`"appManifest": true` is set on the `expo-constants` section: its module reads
`platform.appManifest` (the app's `app.json` or `app.config.js`), which is only bundled when a
section says so.

## Known problem

With the esbuild build, `import "expo-constants"` is answered by react-native-roku's own
rewrite and not by the real library, even when this package supplies `ExponentConstants`
(`build/esbuild.mjs`, the `args.path === "expo-constants"` branch, which does not check
the supplied libraries; the Metro build does). `Constants` therefore comes from the rewrite
until that is fixed, and the `ExponentConstants` module here is registered but unused.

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
