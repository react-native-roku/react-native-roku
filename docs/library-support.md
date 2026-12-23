# Using React Native libraries on Roku

Keep the library's normal import and JavaScript. Try one real operation.
If it needs a missing native service or view, look for a binding in the
library or install a companion such as `@react-native-roku/adapters` beside
it in the app's `dependencies`. The renderer supplies React Native primitives,
device services and native registration. See the [author guide](porting-a-library.md)
for a runnable example of each packaging option.

## Ownership and migration

From the rc.0 preview, replace scoped aliases covered by the companion with
the original libraries. Keep the scoped CSS Interop package. Review the
lockfile and build messages, then retest the operations the app calls.
The published renderer no longer bundles legacy adapters. To roll back,
restore the renderer, dependencies, app configuration and lockfile together.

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
Only a breaking change to `RokuPlatform` or factory signatures raises the
level. Adding a service keeps it unchanged. Use an optional renderer peer
range. A mismatch warns and the build continues.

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
The cost column records measured differences against the named comparison.
A dash means there is no measurement. Keep a functioning library entry
even when it costs more memory or launch time.
