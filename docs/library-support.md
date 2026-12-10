# Supplying Roku native modules and views from a library

Experimental. The `react-native-roku/native` entry may change in any release;
the [changelog](../CHANGELOG.md) lists every change. See
[API stability](api-stability.md).

Most React Native libraries are JavaScript on top of a native module that they
ask the platform for by name, for example
`TurboModuleRegistry.get("RNCAsyncStorage")`. Roku has no such module, so the
build normally either replaces the whole library with its own version (an
adapter, see [compatibility](compatibility.md)) or leaves the library's native
part as a stub that does nothing.

A library can instead keep its own JavaScript and bring its Roku native module
with it. This page is for the library's author.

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

Version one has two capabilities:

- `storage(section)` returns `{ keys(), read(key), write(key, value) }` over
  the channel's persistent storage in a section you name. Values are strings,
  and `write(key, null)` removes the key. `keys()` rejects with
  `C21_STORAGE_HOST` when the host cannot list keys.

- `viewHandle(root, methods)` makes the ref handle of a native view. See
  [Supplying a native view](#supplying-a-native-view).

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
- When the library is not installed, the name reads as the usual warning stub,
  and the one-time development warning says which package includes it, for
  example "RNFSManager is part of react-native-roku's support for
  react-native-fs and is included when that package is installed."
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

Until upstream libraries ship Roku code, this is the recommended way to give a
library Roku support. Put the Roku files in a small separate package, a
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

- `for` is one package name. Anything else, or a `for` with no `nativeModules`
  and no `nativeComponents`, stops the build.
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
