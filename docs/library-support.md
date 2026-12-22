# Supplying Roku native modules and views from a library

Experimental. The `react-native-roku/native` entry may change in any release;
the [changelog](../CHANGELOG.md) lists every change. See
[API stability](api-stability.md).

Most React Native libraries are JavaScript on top of a native module that they
ask the platform for by name, for example
`TurboModuleRegistry.get("RNCAsyncStorage")`. Roku has no such module, so the
build normally either replaces the whole library with its own version (an
adapter, see [compatibility](compatibility.md)) or leaves the library's native
part unavailable.

A library can instead keep its own JavaScript and bring its Roku native module
with it. This page is for the library's author.

## Review startup and library access

Before building, review each dependency that runs a setup file, requests
the public app manifest, replaces another library's files or changes that
library's native file selection. In roku.config.json list each approved
provider at its exact installed version, for example
`"trustedLibraries": ["my-provider@1.2.3"]`. An unapproved request stops
the build. Review the reported files and lockfile integrity on each update.
Approval covers the entire provider version. Code runs together in the app
and the manifest is shared once included. Never put secrets in it.

## Declare the module

In the library's `package.json`, list each native module name and the file that
builds it. The file must be inside the package and the path starts with `./`:

```json
{
  "name": "some-library",
  "react-native-roku": {
    "nativeModules": {
      "RNSomeModule": "./roku/RNSomeModule.ts"
    }
  }
}
```

## Write the file

The file's default export is a function. It receives the platform and returns
the module object, with the methods the library's JavaScript calls:

```ts
import type { RokuPlatform } from "react-native-roku/native";

export default function createModule(platform: RokuPlatform) {
  const store = platform.storage("some-library");
  return {
    getItem: (key: string) => store.read(key),
    setItem: (key: string, value: string) => store.write(key, value),
    removeItem: (key: string) => store.write(key, null),
    getAllKeys: () => store.keys(),
  };
}
```

The platform calls the function once, the first time the name is looked up
through `TurboModuleRegistry.get`, `TurboModuleRegistry.getEnforcing` or
`NativeModules`, and keeps the result. A lookup can happen while the library
is imported, before the app has a screen, so the function must not need the
device yet. Everything on `platform` finds the device when a method is called,
not when you call `platform.storage(...)`.

## What `platform` offers

These are the capabilities:

- `storage(section)` returns `{ keys(), read(key), write(key, value) }` over
  the channel's persistent storage in a section you name. Values are strings,
  and `write(key, null)` removes the key. `keys()` rejects with
  `C21_STORAGE_HOST` when the host cannot list keys.

- `viewHandle(root, methods)` makes the ref handle of a native view. See
  [Supplying a native view](#supplying-a-native-view).

- `appManifest` is the app's evaluated Expo or app config (`app.json`,
  `app.config.js`) as an object, or `null` when the app has none. The build
  includes the config only when the package that reads it says so with
  `"appManifest": true` in its declaration (in its section, for a companion),
  so an app whose libraries never read it carries none of it. Without that key
  the value is `null` and a development build warns once. The config is parsed
  on first use.

- `linking` is `{ current(), subscribe(listener) }`. `current()` returns the
  link that opened the channel, or the latest link after it, as a string, or
  `null`. It is `null` until the first screen is mounted, which is after
  `setup` runs. `subscribe(listener)` calls `listener(url)` for each later link
  (also before the first screen is mounted) and returns the function that stops
  it.

- `launch` is `{ hold(), release() }`: the way a splash screen keeps Roku's
  launch-complete signal back until the app is ready. `hold()` has no effect
  once the signal has gone. `release()` lets it go as soon as the first screen
  is committed.

- `fonts` is `{ registerPackaged(family, face), has(family) }` over the fonts the
  channel packaged when it was built (`roku.config.json` "fonts").
  `registerPackaged` makes the packaged font `face` answer to `family`. `has`
  says whether a family or face of that name was packaged. Both need the first
  screen to be mounted: before that `registerPackaged` does nothing and `has`
  is `false`, so use them when a method is called, not in `setup`.

Ask for more in an issue before working around a missing capability.

## What the app gets

The app lists the library in `dependencies`. The build reads the `package.json`
of each dependency (nothing in a dependency runs), and for each declared module
the generated application entry registers it before the app's own code loads.
The library's Roku file is only evaluated when its name is first looked up.

- The library's real JavaScript is bundled. If the library also has an adapter
  in this package, the adapter is not used for that package, including its
  subpath imports.
- Roku is a React Native platform to that library: where it has both
  `Foo.native.ts` and `Foo.ts`, the build takes the `.native` file, after
  `.roku` and `.tv`. For other libraries the plain file still wins, unless the
  app sets `platformFileOrder` in `roku.config.json`.
- The build says which modules and views came from which library and version,
  and no longer warns that the library has native code and no adapter.
- A module a library registered is found before Roku's own module of the same
  name. A name nobody registered behaves as it did before.
- A name can be supplied by one package only. Two installed libraries that
  declare the same name stop the build and the message names both. Registering
  one name twice in code throws `C03_NATIVE_REGISTRY`.
- A declaration that does not start with `./`, points at a file that does not
  exist or leaves the package stops the build.

## Built-in native modules

This package supplies the Roku half of a few libraries itself. Each one is a
native module that the build registers, through the same by-name registry, only
when the app has the library installed. An app that does not install a library
carries none of that library's module code, even if it reads `NativeModules`.

| Native module                                              | Included when this is installed     |
| ---------------------------------------------------------- | ----------------------------------- |
| `AmplitudeReactNative`, `AmplitudeReactNativeConnectivity` | `@amplitude/analytics-react-native` |
| `AnalyticsReactNative`                                     | `@segment/analytics-react-native`   |
| `Sovran`                                                   | `@segment/sovran-react-native`      |
| `RNEncryptedStorage`                                       | `react-native-encrypted-storage`    |
| `RNFSManager`                                              | `react-native-fs`                   |
| `RNKeychainManager`                                        | `react-native-keychain`             |
| `RNPurchases`                                              | `react-native-purchases`            |
| `RNVectorIcons`                                            | `react-native-vector-icons`         |
| `TrackPlayerModule`                                        | `react-native-track-player`         |

- A package counts as installed when Node would find it from the app's
  directory, as for any other library on this page. The scoped
  `@react-native-vector-icons/*` packages ask for a different module,
  `VectorIcons`, which is not supplied.
- The module is looked up the same way as a library's own:
  `NativeModules.RNFSManager`, `TurboModuleRegistry.get("RNFSManager")` and
  `TurboModuleRegistry.getEnforcing("RNFSManager")`. Its code loads on the first
  lookup.
- A name that an installed library or companion declares wins over the built-in
  module, with no message. The build does not list built-in modules.
- Without the library, optional lookup returns null and enforced lookup throws.
- An app that does not use the generated entry (a hand-written launcher, or your
  own unit tests) gets no built-in modules. Register what you need with
  `registerNativeModule` before the code that reads it.

## Supplying a native view

Many libraries draw with a native view they ask for by name, for example
`requireNativeComponent("RCTVideo")`. A library can supply that view in the same
way as a module: with a Roku file whose component draws the view out of what Roku
has.

### Declare the view

Add `nativeComponents` next to, or instead of, `nativeModules`. The keys are
native component names; each value is a file inside the package, starting with
`./`:

```json
{
  "name": "some-library",
  "react-native-roku": {
    "nativeModules": { "RNSomeModule": "./roku/RNSomeModule.ts" },
    "nativeComponents": { "RCTSomeView": "./roku/RCTSomeView.tsx" }
  }
}
```

A package that declares modules, views or both is a package that supplies its
own Roku code: its adapter is skipped, its `.native` files win and it gets no
native-code warning, as described above. A module and a view may share a name,
because they are looked up in separate tables. Two installed libraries that
declare the same view name stop the build, and the message names both. Calling
`registerNativeComponent` twice with one name throws `C03_NATIVE_REGISTRY`.

### Write the file

The file's default export is a function that receives the platform and returns
the component. The platform calls it once, the first time the name is looked up,
and keeps the result. The component receives the props the library passes, and
the ref:

```tsx
import { forwardRef, useImperativeHandle, useRef } from "react";
import { View } from "react-native";
import type { RokuPlatform } from "react-native-roku/native";

export default function createView(platform: RokuPlatform) {
  return forwardRef<object, { label?: string }>(function SomeView(props, ref) {
    const root = useRef<View>(null);
    useImperativeHandle(
      ref,
      () =>
        platform.viewHandle(root, {
          setNativeProps(next: Record<string, unknown>) {
            // Apply the props your view understands.
          },
        }),
      [],
    );
    return <View ref={root} />;
  });
}
```

The name is found by `requireNativeComponent(name)` from `react-native` and from
`react-native/Libraries/ReactNative/requireNativeComponent`, by
`codegenNativeComponent(name)` from `react-native` and from
`react-native/Libraries/Utilities/codegenNativeComponent`, and by
`NativeComponentRegistry.get(name, ...)`. The library gets back the component
your function returned. A name nobody registered behaves as it did before: the
view draws its children and says once in development that it has no Roku view
manager.

### The ref handle

`platform.viewHandle(root, methods)` makes the handle that `useImperativeHandle`
gives the library. `root` is a ref to the `View` your component renders as its
outermost view. The handle:

- has the same node handle as that view, so `findNodeHandle(handle)` returns the
  view's number while the view is mounted and `null` otherwise;
- has the view's `measure`, `measureInWindow`, `measureLayout`, `requestTVFocus`
  and `focus`, which do nothing when the view is not mounted (a measure callback
  is then not called) and never throw;
- has your own `methods`, which win over the view's. Pass your own
  `setNativeProps` there when the library's JavaScript sends props that way.

### Events and commands

An event is a callback prop that your component calls with a `{ nativeEvent }`
object, as the native view would send it:

```tsx
props.onProgress?.({ nativeEvent: { currentTime: 12.5 } });
```

A command the library sends through `UIManager` or a `codegenNativeCommands`
helper still has no native view to receive it. Give your component's handle a
method for each one the library's JavaScript calls on its ref instead.

### What the file may import

A library's Roku files are bundled with the app. They may import `react`,
`react-native` and the public `react-native-roku/*` entries, for example
`react-native-roku/media` for audio and video, and `react-native-roku/native`
for the types above. They must not import Android or iOS code.

## Roku support for a library you do not own

Companion packages are experimental. Until upstream libraries ship Roku code,
this is the recommended way to give a
library Roku support. No companion package is published on npm yet: the package
names on this page, such as `react-native-roku-async-storage` and
`react-native-roku-expo`, are examples of the layout, not packages you can
install. Put the Roku files in a small separate package, a
companion, that sits next to the untouched library from npm. The library keeps
its own code on every other platform, and the companion holds only the Roku
files and the declaration.

A companion's layout:

```text
react-native-roku-async-storage/
  package.json
  roku/RNCAsyncStorage.ts
```

Its `package.json` names the library it serves with `for`, declares the native
modules and views as above, and states the library versions it was written for
in `peerDependencies`:

```json
{
  "name": "react-native-roku-async-storage",
  "version": "0.1.0",
  "peerDependencies": { "@react-native-async-storage/async-storage": "^2.1.0" },
  "react-native-roku": {
    "for": "@react-native-async-storage/async-storage",
    "nativeModules": { "RNCAsyncStorage": "./roku/RNCAsyncStorage.ts" }
  }
}
```

The app installs both the library and the companion, and lists both in
`dependencies`. At build time:

- `for` is one package name. Anything else, or a `for` with none of the keys
  below (`nativeModules`, `nativeComponents`, `setup`, `files`, `nativeFiles`,
  `appManifest`), stops the build.
- When the library is installed, it is treated as a library that declared the
  modules and views itself: its adapter is skipped (including subpath imports),
  its `.native` files win over its plain files, and it gets no native-code
  warning. The companion's own files are bundled and registered as described
  above. The build message names both, for example
  `RNCAsyncStorage (react-native-roku-async-storage@0.1.0 for @react-native-async-storage/async-storage@2.2.0)`.
- When the library is not installed, nothing of the companion is registered and
  nothing is skipped. The build says once that the companion supplies Roku
  support for a library the app does not install, so it is not used.
- The companion's `peerDependencies` range for the library is checked. If the
  installed version is outside it, the build warns once that the companion's
  Roku support may be incomplete, and goes on. A prerelease of a matching
  version counts as matching. No range, or a range that is not semver
  (`workspace:*`, a tag), gives no warning.
- Two companions for the same library are fine, as long as they do not declare
  the same native name.

## One companion for several libraries

A companion that serves a family of libraries (the Expo packages, for example)
lists one section for each library under `libraries`, instead of `for`:

```json
{
  "name": "react-native-roku-expo",
  "version": "0.1.0",
  "peerDependencies": {
    "expo-modules-core": "^3.0.0",
    "expo-linear-gradient": "^15.0.0"
  },
  "react-native-roku": {
    "libraries": {
      "expo-modules-core": {
        "setup": "./roku/installExpoGlobal.ts",
        "nativeModules": {
          "ExpoModulesCore": "./roku/ExpoModulesCore.ts",
          "EXDevLauncher": null
        }
      },
      "expo-linear-gradient": {
        "files": {
          "build/NativeLinearGradient": "./roku/NativeLinearGradient.tsx"
        }
      }
    }
  }
}
```

`"for": "some-library"` with its keys beside it still works and means exactly
`"libraries": { "some-library": { ...those keys } }`. Using `for` and
`libraries` together stops the build. A library that declares Roku code for
itself, with no `for` and no `libraries`, may use `nativeModules`,
`nativeComponents` and `setup`.

A section has any of five keys, and at least one: `nativeModules` and
`nativeComponents` as above, and the three below. A section with none of them,
or with a key that is not one of these five (a typo, for example
`nativeModule`), stops the build, and the message names the key.

- A section applies only when its library is installed (found from the app's
  directory, as above). Then that library is supplied: its adapter is skipped
  for every import path of the package, it gets no native-code warning, and its
  `.native` files win over its plain files (unless `nativeFiles` is `false`).
  The sections for libraries the app does not install are skipped without a
  message and add nothing to the bundle.
- If the app installs none of a companion's libraries, the build says once that
  the companion supplies Roku support for libraries the app does not install
  (it names them), so it is not used.
- The companion's `peerDependencies` range is checked for each installed
  library, with the warning text above.
- Two packages that declare the same native name still stop the build, except
  for a name declared absent (below).
- The build message names the companion and the library for each module and
  view, as it does for `for`.

### `setup`: a file that runs before the app

```json
"setup": "./roku/installExpoGlobal.ts"
```

Some libraries expect their native side to have installed something before any
JavaScript runs. Roku has no `window` for them to find, so the companion
installs it first. The file's default export is a function that receives the
platform:

```ts
import type { RokuPlatform } from "react-native-roku/native";

export default function setup(platform: RokuPlatform) {
  (globalThis as { expo?: object }).expo ??= { modules: {}, appManifest: platform.appManifest };
}
```

The generated entry runs each applicable setup once, after every registration
and before the app's own code loads, ordered by package name and then library
name. A setup that throws does not stop the app: the platform warns once in a
development build, naming the package and library, and goes on. A setup runs
before the first screen is mounted, so `platform.linking.current()` is `null`
and `platform.fonts` does nothing yet; ask for them when a method is called.

### A native module declared absent

```json
"nativeModules": { "EXDevLauncher": null }
```

A library may probe for a module and take another path when it is missing. A
name given as `null` says that the name is known and not present on Roku:
`NativeModules.EXDevLauncher` is `undefined` (and `in` and `Object.hasOwn` are
false), `TurboModuleRegistry.get("EXDevLauncher")` returns `null`, and
`TurboModuleRegistry.getEnforcing("EXDevLauncher")` throws React Native's own
error, "TurboModuleRegistry.getEnforcing(...): 'EXDevLauncher' could not be
found." Unknown required modules also throw. If any package, or a built-in module, supplies a real module of that
name, the real one wins and the `null` is dropped without a message. Two
packages may both declare the same name absent. A hand-written launcher states
the same with `declareNativeModuleAbsent(name)` from `react-native-roku/native`.

### `files`: a library file that the companion replaces

```json
"files": { "build/NativeLinearGradient": "./roku/NativeLinearGradient.tsx" }
```

For a library whose Roku half is one file, the companion supplies that file and
leaves the rest of the library alone. The key is a path inside the library,
relative to the library's folder, without a platform suffix (`.native`,
`.android` and the like) and without an extension. The value is a file in the
companion, with the same rules as the other paths. Whenever either bundler
resolves a file of that library whose path, without platform suffix and
extension, equals the key, the companion's file is bundled instead. That holds
for a relative import inside the library and for a subpath import such as
`expo-linear-gradient/build/NativeLinearGradient`. The companion's file imports
as usual from the companion, and may import the library's own file of that
name, which is then bundled as well.

The key must match a file that the installed library has, in any platform
variant and any extension the build knows. If it does not, the build stops and
says which companion, which key, and which version of the library is installed:
that is how a library release that moved the file is found. Two companions
cannot replace the same file.

The build message counts the replaced files for each library, for example "2
files of expo-linear-gradient come from react-native-roku-expo@0.1.0". Each is
library code that does not run, so the count is part of how well the library is
supported.

### `nativeFiles: false`

```json
"nativeFiles": false
```

The library is supplied (its adapter is skipped, and there is no native-code
warning), but it keeps the default file order, `.roku`, `.tv` and then the plain
file, instead of preferring `.native`. Use it for a library whose `.native` file
is the iOS or Android implementation and whose plain file is the portable one.
Only `false` or leaving it out is valid.

### `appManifest: true`

```json
"appManifest": true
```

The package's Roku code reads the app's config through `platform.appManifest`.
The build then puts the app's evaluated config into the bundle; without the key
it does not, and `platform.appManifest` is `null`. A library that declares its
own Roku code can use the key too. Only `true` or leaving it out is valid.

### Expo's platform name

Expo's Babel preset replaces `process.env.EXPO_OS` with the platform name on
every platform, and the Expo libraries read it. Both bundlers replace it with
`"roku"`, the same string as `Platform.OS`. An app that never writes it builds
the same bytes as before.

### Metro

The same rules apply to Metro. The rewrite of `process.env.EXPO_OS` is done by
the Roku Babel transformer.

## Keeping a library on its adapter

An app that installs a companion for several libraries can keep some of them on
react-native-roku's built-in adapter, and use the companion for the rest. This
is how an app moves to a companion one library at a time, and how it moves one
library back. List the libraries in `roku.config.json`:

```json
{
  "keepAdapters": ["expo-secure-store"]
}
```

- For each listed library that is installed, the companion's declarations for it
  are not applied: no native modules or views, no setup, no replaced files and
  no change of file order. The library's imports resolve to the adapter in both
  bundlers, exactly as when no companion is installed. The companion's other
  libraries are not affected.
- It works the same for a library that declares Roku code for itself.
- Each name must be a package that this version has an adapter for (see
  [compatibility](compatibility.md)). Any other name, a subpath such as
  `expo-router/stack` or a value that is not a list of names stops the build.
- The build lists the kept libraries, for example
  `Built-in adapters kept by roku.config.json "keepAdapters": expo-secure-store (not react-native-roku-expo@0.1.0).`
  It warns once for a listed library that no installed package supplies Roku
  code for, since the entry then changes nothing.
- Libraries of one family can depend on each other. When a kept library's
  section in the companion has a `setup`, the build warns that the setup does not
  run. In the Expo companion, `expo-modules-core` is such a library: the other
  Expo libraries reach their Roku modules through it, and its adapter does not
  look up a companion's modules, so keep `expo-modules-core` on the adapter only
  together with the Expo libraries that use it.
- Stored values: a library's adapter and its companion must read each other's
  stored data before an app moves between them. Check this for each library
  that stores values.

## Library health

How well a library is supported is a number, not a claim. A companion keeps a
coverage file for each library it serves: `roku/coverage.ts` in a companion for
one library, `roku/<library>/coverage.ts` in a companion for several. The file
exports tables that list every native name the library asks for (module
methods, view props, events, globals), each as:

- `works`: does what the library documents;
- `partial`: does part of it, with a note that says what is missing;
- `not-on-roku`: does nothing on Roku, with a note that says why.

A test in the companion reads the spec files of the installed library and fails
when the library asks for a name the coverage file does not list, so a new
upstream release shows up as a failing test and not as a feature that silently
does nothing.

`pnpm library:health` prints one line for each library from those files: the
three counts, the library version range the companion was written for, and the
number of library files the companion replaces (`files`), which is library code
that does not run on Roku. `--json` prints the same facts as JSON.
