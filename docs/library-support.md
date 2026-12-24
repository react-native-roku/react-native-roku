# Using React Native libraries on Roku

Keep the library's normal import and JavaScript. Try one real operation.
If it needs a missing native service or view, look for a binding in the
library or install a companion such as `@react-native-roku/adapters` beside
it in the app's `dependencies`. Any author can publish a companion.
The maintained package has no special priority or permissions.
The renderer supplies React Native primitives,
device services and native registration. See the [author guide](porting-a-library.md)
for a runnable example of each packaging option.

## Ownership and migration

From the rc.0 preview, replace scoped aliases covered by the companion with
the original libraries. Keep the scoped CSS Interop package. Review the
lockfile and build messages, then retest the operations the app calls.
The published renderer no longer bundles legacy adapters. To roll back,
restore the renderer, dependencies, app configuration and lockfile together.

For example, use `react-native-reanimated@4.7.1` and
`react-native-worklets@0.13.0` directly. The Roku resolver selects
Reanimated's native style helper. Neither needs React Native Web or a
companion binding.
Test the rendered view as well as its completion callback. Synchronous
UI dispatch through `runOnUISync` is unavailable on this single runtime.

## Versioned binding contract

A library declares native names in its `package.json`. Each file stays inside
the package and exports a default factory taking `RokuPlatform` and returning
a module or view. The build registers factories before the app runs. First
lookup loads the factory once.

```json
{
  "react-native-roku": {
    "binding": 1,
    "nativeModules": { "RNCaptionPreference": "./roku/RNCaptionPreference.ts" }
  }
}
```

Omitting `binding` means level 1. The build rejects unsupported levels.
Import `supportedBindingLevels` from `react-native-roku/build` to inspect them.
Level 1 covers the declaration keys below, the factory signatures, the
[`RokuPlatform` services](porting-a-library.md#what-platform-offers) and the
listed imports. Breaking this contract requires a new binding level. Adding
a service keeps the level unchanged. Use an optional renderer peer range.
A peer mismatch produces a warning. A declared range that includes
releases missing an imported stable name fails the build. For library
packages, see the [working example](add-roku-support.md).

## Binding imports

[Binding API 1.0.0](../build/bindingAPI.json) lists names, type signatures
and the first renderer release providing each name. The version of the API
report is independent of the manifest's binding level. `pnpm bindings:check`
compares the generated declarations and the [release notes](https://github.com/react-native-roku/react-native-roku/blob/v0.88.4-rc.1/compatibility/binding-releases.json).
When changing the contract, review the diff, then run
`pnpm bindings:record VERSION "NOTE"` with a new API version.

Use React, React Native and these stable renderer entries in a binding.
The build warns about other renderer imports in declared files and local
helpers. A computed import can evade this check.

- `react-native-roku/native` for platform types and native registration
- `react-native-roku/react-native` for React Native types and components
- `react-native-roku/primitives` for host hooks, device operations and views
- `react-native-roku/drawing` for vector drawing
- `react-native-roku/image` for images
- `react-native-roku/motion` for animation
- `react-native-roku/scene` for scene types and host errors

A package cannot supply its own SceneGraph nodes or BrightScript. If a
library needs a new native capability, it must wait for a renderer release.

## Testing in Node

The [Node test helper](add-roku-support.md) at `react-native-roku/testing/binding`
runs in the library's test process. Keep it out of channel code.

## Choosing a factory

A library's own declaration wins over a companion for the same native name.
To override that choice, name the provider in `roku.config.json`.

```json
{
  "nativeProviders": {
    "nativeModules": { "RNCaptionPreference": "rn-caption-preference-roku" }
  }
}
```

Views use a separate `nativeComponents` map. The build prints the selected
provider. A missing choice, two libraries or two companions claiming the
same name stop the build. A module declared as `null` signals absence and
always gives way to a real factory.

## One companion for several libraries

Put `binding` beside `libraries` under `react-native-roku`. Key each section
by the target package name. Use an optional tilde peer per tested minor,
such as `~2.2.0`. Missing targets contribute nothing. An installed version
outside the tested range gets one warning. For a single target, `for`
with the section fields beside it is equivalent.

- `nativeModules` and `nativeComponents` map names to factories.
- `setup` runs after registration and before the app. `appManifest: true`
  includes evaluated app config in the bundle.
- `nativeFiles: false` restores plain files ahead of `.native` variants.
- `files` maps a target path without extension or platform suffix to a
  replacement, for example `{"src/device":"./roku/device.ts"}`.
- `subpaths` maps imports below the package root. `entry` replaces the root.
  Follow the [entry criteria](porting-a-library.md#when-the-javascript-entry-itself-needs-to-change).

## Review library access

Packages in the app's `dependencies` need no further approval. For other providers' setup,
manifest access or cross-package changes, review the provider and add its
name or range to `roku.config.json`, for example
`"trustedLibraries": ["@scope/provider@~1.2.0"]`. Check the provider and
affected targets in the build output. Build plugins execute on the build
machine and always require explicit selection in `buildPlugins` by the
provider's own package name.

## Library health

Use the generated operation table as the source of support claims. From
the renderer checkout run `pnpm library:health --packages=/path/to/unpacked-provider`.
It reads `roku-support.json`. **tv** means the operation ran on the listed
Roku model and OS. **host** means recording host only. **unsupported** means
the operation rejects with the documented error. Never simulate success.
A **binding** provides the native name the library uses. A **platform file**
fills a choice the library already makes by platform. A **replacement**
takes over shared code in an entry, subpath or file. When a library has both
kinds of files, count them separately and flag the library as a replacement.
A provider may include `roku-inventory.json` keyed by library, with `class`,
`lines`, `platformFiles`, `platformLines`, `replacementFiles`,
`replacementLines`, `tested` (exact version) and `privateImports` (paths). The cost column records measured differences against the named comparison.
A dash means there is no measurement. Keep a functioning library entry
even when it costs more memory or launch time.
