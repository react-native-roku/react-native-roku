# Supplying Roku native modules from a library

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

Version one has one capability:

- `storage(section)` returns `{ keys(), read(key), write(key, value) }` over
  the channel's persistent storage in a section you name. Values are strings,
  and `write(key, null)` removes the key. `keys()` rejects with
  `C21_STORAGE_HOST` when the host cannot list keys.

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
- The build says which modules came from which library and version, and no
  longer warns that the library has native code and no adapter.
- A module a library registered is found before Roku's own module of the same
  name. A name nobody registered behaves as it did before.
- A name can be supplied by one package only. Two installed libraries that
  declare the same name stop the build and the message names both. Registering
  one name twice in code throws `C03_NATIVE_REGISTRY`.
- A declaration that does not start with `./`, points at a file that does not
  exist or leaves the package stops the build.
