# Supplying Roku native modules and views from a library

Start with the [step-by-step library guide](porting-a-library.md) for a working example of both packaging options.

The [stable API](api-stability.md) includes `react-native-roku/native`, the
library’s own `nativeModules` and `nativeComponents` declarations, and the
factory signatures below. A library can ship its own Roku implementation
alongside its usual JavaScript. The generated entry registers factories before
loading the app. The first lookup of a native name loads its implementation.
Use the public `RokuPlatform` services and keep OS-specific code in the factory.

Reuse a working declaration if one exists. Otherwise an app or community
maintainer can supply a companion without changing the library.
Keep the original library's test and release process intact. Separate
companion packages and file overlays remain experimental. See [registration and rollback](compatibility.md#library-registration).

Both bundlers associate a declaration with the installed package directory,
including the real directory behind a workspace symlink. A companion and a
library declaration for the same name must target the same physical copy.
If the build reports conflicting copies, align dependency versions and deduplicate
the installation before rebuilding.

## Versioned binding contract

For a library that opts in, the smallest change is a factory and a manifest
entry. Keep the public JavaScript, types and mobile entry points. The
[working example](porting-a-library.md#option-a-ship-the-factory-in-your-library)
shows the complete package. An app using that library needs no separate
registration or build plugin for these two declarations.

| Manifest key under `react-native-roku`         | Default export of the declared file                                                                                |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| [`nativeModules`](#declare-the-module)         | A function receiving `RokuPlatform` and returning the library's native methods.                                    |
| [`nativeComponents`](#supplying-a-native-view) | A function receiving `RokuPlatform` and returning a React component that handles the view's props, events and ref. |

Map the exact native name to a published file inside the package. Each
registry caches its first lookup. Wait until a method runs or a view mounts
to use device services. Preserve the library's error behavior and release
subscriptions and resources when their owner goes away. A new JavaScript
feature needs binding changes only if it requires a different native operation.

**Version the binding with the existing renderer peer.** Set
`peerDependencies["react-native-roku"]` to the tested renderer range. In
multiplatform packages, mark it optional in `peerDependenciesMeta` so a
mobile install can omit the renderer. Roku still checks the range before
registration. An incompatible or unreadable range stops the build. Older
providers without a renderer peer still load without a version check.

- During prereleases list exact tested versions, such as `0.88.4-rc.1`.
  Combine additional tested versions with `||`. Broad ranges can include
  prereleases in the renderer's range check.
- For stable APIs follow the [renderer release line](versioning.md). Retest
  the native operation and cleanup before extending support to another line.
  A companion's peer range for its target library is a separate
  [compatibility warning](#roku-support-for-a-library-you-do-not-own).
- Use the documented [platform services](#what-platform-offers). Check the
  [API classification](api-stability.md) before depending on another export.
  Media surfaces, JavaScript replacements and build hooks need separate
  compatibility tests. A matching peer alone cannot prove device behavior.

## Review library access

The application must approve transitive startup code, access to the
public app manifest and changes to another library's files or file selection.
After reviewing the installed source and locking its integrity, add exact
versions such as `"trustedLibraries": ["my-provider@1.2.3"]` to roku.config.json.
Unapproved requests fail the build. Direct dependencies can run their own
setup. Each build reports provider, target, setup, manifest request and file
changes in deterministic order. Check this list when updating dependencies.
Approval applies to the whole provider version. All code shares the application
runtime. Never put secrets in public configuration.

For published library versions, see [the preview dependencies](#try-the-published-preview).

## Supply a Roku entry

A library that needs different JavaScript on Roku can add
`"react-native-roku": { "entry": "./roku/index.ts" }` to its package manifest.
Include the file in the published package. The experimental entry applies to
the exact package import in the app's resolved copy. Map additional public
imports with `"subpaths": { "widgets/view": "./roku/view.ts" }` alongside
`entry`. Keys are relative to the package name. Unlisted subpaths retain normal
resolution. Files must exist inside the declaring package. The file can import the library's shared source by relative path.
Use native factories alone when the ordinary JavaScript already works.

Generated projects do this automatically. A custom launcher can call
`prepareLibraryBindings(root)` from `react-native-roku/build/project`, pass
the returned `library` to the Roku bundler plugin and include `code` before
loading the application. Forward `warnings` to the developer. Register once.
Use the application directory as the root. Both bundlers traverse installed
dependencies, optional dependencies and peers, including linked workspaces.
They ignore development-only dependencies. A second argument can add roots
for a custom launcher. No package list is required for a standard workspace.
Two physical copies declaring bindings for one dependency fail the build.
The [renderer peer](#versioned-binding-contract) applies to both bundlers.
The launcher helper remains experimental.

The public native entry also exposes `observeScrollOffset`, `styleComponent`
and `rokuColor` for views and animations, plus `degraded` and `warnOnce`
for diagnostics. These helpers do not provide a separate worklet runtime.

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

## Ownership and migration

Test the operation with the original package first. Keep ordinary JavaScript
when it works. For a missing device operation, a library or companion can
declare a factory. See [how to maintain the binding](porting-a-library.md#maintaining-support-as-the-library-changes)
when the library adds features or takes over a companion's implementation.

The historical analytics, keychain, purchases, filesystem, player and icon test
factories are outside the published package. An application that relied on one needs a library implementation or
an explicit replacement before upgrading.

The platform archive contains React Native core, host primitives and the
registration mechanism. Install Roku-capable versions of the libraries you
use, keep their normal import names and verify the operations your app calls.
The source repository retains historical adapters for regression tests.
The archive rejects `keepAdapters` and `legacyAdapters: true`. To roll back,
restore your previous renderer, dependencies and lockfile together.

### Try the published preview

Keep stable apps on `react-native-roku@0.88.3` with bundled adapters.
On a separate branch, merge the entries you need into your Roku app’s
dependencies. For example, an app that uses Video and AsyncStorage can use
these exact versions with the published renderer.

```json
{
  "dependencies": {
    "react-native-roku": "0.88.4-rc.0",
    "react-native-video": "npm:@react-native-roku/react-native-video-roku@6.20.0-roku.1",
    "@react-native-async-storage/async-storage": "npm:@react-native-roku/async-storage-roku@2.2.0-roku.1"
  }
}
```

Keep the usual upstream imports. Install, review the lockfile, then rebuild
and exercise your app. Use exact aliases because an unversioned scoped install
can resolve to the empty `0.0.0-stage` placeholder. These packages target
rc.0. Keep the experimental rc.1 companion in a separate test app.

### Try the preview from source

From the `v0.88.4-rc.0` checkout, run `node scripts/adapter-preview/run.mjs` to build
25 ports from the pinned public forks and test fresh React Native and TV apps.
See the [source review instructions](https://github.com/react-native-roku/react-native-roku/blob/v0.88.4-rc.0/scripts/adapter-preview/README.md)
for prerequisites and the local dependency policy. These ports require
0.88.4-rc.0. Stable 0.88.3 applications should keep their bundled adapters.

### Public primitives

- `react-native-roku/motion` exposes the frame clock, reactive values,
  timing curves and subscriptions shared with core Animated.
- `react-native-roku/primitives` exposes host and element hooks, native styles,
  linking and launch lifetime operations. Diagnose unsupported features with
  the supplied warning helpers.
- `react-native-roku/drawing` exposes vector shapes, atlas keys and the
  dynamic raster path. Keep package-specific components and props in the library.
- `react-native-roku/media` exposes SceneGraph audio and video nodes.
  The library translates observations to its callback and ref contract.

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

A companion is an experimental option when changing the library is impractical.
The package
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
itself, with no `for` and no `libraries`, can also use these keys and can specify its own `entry`.

Each section needs at least one declaration. It may use `nativeModules`,
`nativeComponents`, `setup`, `appManifest`, `files`, `nativeFiles`, `entry` and
`subpaths`. Unknown keys stop the build.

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
found." Unknown required modules also throw. If an installed package supplies a real module of that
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

By default a provider prefers `.native` to a plain file. Set `nativeFiles` to
`false` to retain the normal order of `.roku`, `.tv`, then plain files. Use a
`files` overlay for exceptions. For example, a library can select one portable
native file while leaving its other imports alone.

```json
{
  "react-native-roku": {
    "nativeFiles": false,
    "files": { "src/platform": "./src/platform.native.js" }
  }
}
```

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

## Library health

A library can keep a coverage inventory in `roku/coverage.ts`. A companion
that serves several libraries uses `roku/<library>/coverage.ts`. Each table
lists the native names the library uses, including module methods, view props,
events and globals. Classify each name as `works`, `partial` or `not-on-roku`
and explain limitations. Test these tables against the actual native spec so
that upstream changes require a review.

Run `node scripts/library-health.mjs --packages=/path/to/trusted/sources`
with one source folder per package. This command imports the coverage files.
Use only sources you trust. The report lists the target version, counts for
each category and the number of file replacements. Add `--json` for JSON.
Missing records and device verification are separate from these counts.

### Companion entry points and build hooks

These two companion features require the 0.88.4-rc.1 development renderer. The published
0.88.4-rc.0 preview supports the [native module example](porting-a-library.md)
without them.

A trusted companion can supply an installed library's root import with
`entry` and individual imports with `subpaths`. Both forms use files inside
the companion. An absent target contributes nothing. Unlisted imports retain
normal resolution. A second provider for an import stops the build. The
renderer and React Native cannot be replaced this way.

```json
{
  "react-native-roku": {
    "libraries": {
      "example-ui": {
        "entry": "./roku/index.ts",
        "subpaths": { "icons": "./roku/icons.ts" }
      }
    },
    "buildPlugin": "./roku/project.mjs"
  }
}
```

Approve the exact companion version in `trustedLibraries`. The optional
top-level build hook also requires naming the companion itself in
`buildPlugins`. Selecting the target library never selects its companion's
hook. Only enable a reviewed hook when its target is installed. These
runtime entries leave the standard TypeScript declarations alone. Put
Roku-specific type mappings in the Roku consumer configuration only.
