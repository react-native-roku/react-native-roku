# Using React Native libraries on Roku

Keep the library's normal import and JavaScript. Try one real operation.
If it needs a missing native service or view, look for a binding in the
library or install a companion such as `@react-native-roku/adapters` beside
it in the app's `dependencies`. Any author can publish a companion.
The maintained package has no special priority or permissions.
The renderer supplies React Native primitives,
device services and native registration. See the [author guide](porting-a-library.md)
for a runnable example of each packaging option.

When a library mounts a video, [the scoped observer](compatibility.md#observing-a-video-view)
receives each observation synchronously before the view’s own handler.

## Does not load yet

Moving from 0.88.3 removes the bundled adapters for these packages.
If your app relies on one, pin `react-native-roku@0.88.3` and keep your
working lockfile until you can replace that use on Roku. The companion
does not supply these adapters. Check imports made by dependencies too.

The first five packages built with production esbuild and threw while the
app started on the offline recording host. That scan used
`react-native-roku@0.88.4-rc.2` with `@react-native-roku/adapters@0.88.0-rc.1`.
The other eight rows describe source code only. Some packages can load
and still lack the operation you need. The scan did not compare 0.88.3
directly or run Metro or a physical Roku.

| Package                                    | What happens with the candidate                                                                         | What to do                                                  |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `react-native-mmkv` 4.3.2                  | Host threw at import. NitroModules rejects Roku.                                                        | Keep 0.88.3 for existing stores.                            |
| `expo-video` 58.0.14                       | Host threw while reading `prototype` on an undefined value.                                             | Port the screen to `react-native-video` with the companion. |
| `@react-native-community/netinfo` 12.0.1   | Host reported `RNCNetInfo` as null. The iOS linking advice cannot fix this on Roku.                     | Keep 0.88.3 or handle request failures in the app.          |
| `@shopify/flash-list` 2.3.3                | Host threw at the new architecture check.                                                               | Use `FlatList` from `react-native`.                         |
| `@shopify/react-native-skia` 2.14.0        | Host could not find `RNSkiaModule`.                                                                     | Use static images for fixed artwork.                        |
| `react-native-webview` 14.0.1              | **Not run.** The shared view shows an unsupported-platform message.                                     | Render the content with native views.                       |
| `react-native-youtube-iframe` 2.4.1        | **Not run.** Its native path imports WebView. Roku has no embedded browser.                             | Omit the embedded page on Roku.                             |
| `react-native-localize` 3.8.0              | **Not run.** The native path requires `RNLocalize`. Shared locale calls read browser language settings. | Keep 0.88.3 or offer a language setting.                    |
| `react-native-permissions` 5.7.0           | **Not run.** The shared `check` and `request` return `UNAVAILABLE`.                                     | Skip mobile permission prompts.                             |
| `react-native-share` 12.3.1                | **Not run.** Requires `RNShare` on import.                                                              | Omit the share action on Roku.                              |
| `@react-native-clipboard/clipboard` 1.17.1 | **Not run.** Requires `RNCClipboard`.                                                                   | Display a short code for the viewer to enter elsewhere.     |
| `react-native-encrypted-storage` 4.0.3     | **Not run.** Throws if `RNEncryptedStorage` is absent.                                                  | Keep 0.88.3 for existing stores.                            |
| `react-native-nitro-modules` 0.37.2        | **Not run** on its own. Native initialization needs `NitroModules`.                                     | Keep 0.88.3 if you depend on its adapter.                   |

For example, move an import of FlashList into `Shelf.tsx` and put a
`FlatList` implementation in `Shelf.roku.tsx`. Import `./Shelf` from the
screen. A top-level import of FlashList in the screen can still run even
if you never render the list. For video, see the
[migration steps](upgrading.md#moving-video-integrations-from-the-preview).

## Try three libraries in the starter

Start in the [app created from the renderer archive](getting-started.md#test-a-specific-archive).
Use the matching companion archive for the `0.88.4-rc.3` renderer and
`0.88.0-rc.1` companion trial. Keep both files available for reinstalls.
The starter disables automatic peer installation, so include the peers
for Screens, Gesture Handler and Expo Image.

```sh
adapters=/absolute/path/to/adapters.tgz
pnpm add -E "@react-native-roku/adapters@file:$adapters" \
  react-native@0.88.1 react-native-screens@4.30.1 react-native-gesture-handler@3.1.0 \
  expo@58.1.1 expo-modules-core@58.2.1 expo-image@58.0.19
```

Check `package.json` for both packages under `dependencies`. If the
renderer is still on 0.88.3, keep that app separate and create a new
trial from the candidate archive. Check the lockfile for duplicate
renderer versions before testing.

For the starter, use the following `tsconfig.react.json`. In an existing
app, apply this change to the Roku TypeScript project only.

```json
{
  "extends": "@react-native-roku/adapters/tsconfig.json",
  "include": ["src"]
}
```

Set the new screen as `entry` in `roku.config.json`.
These three operations need no build plugin. Try a `GestureHandlerRootView`
containing a `ScreenStack` and render the starter’s `catalog-cover.png`
with `Image` from `expo-image`. Put layout styles on a React Native
`View` if TypeScript rejects `style` on the stack or gesture root.
Run `pnpm typecheck` and `pnpm build`, then check the image and Back
navigation on the device.

## Ownership and migration

From the rc.0 preview, replace scoped aliases covered by the companion with
the original libraries. Keep the scoped CSS Interop package. Review the
lockfile and build messages, then retest the operations the app calls.
The 0.88.4 candidate no longer bundles legacy adapters. To roll back,
restore the renderer, dependencies, app configuration and lockfile together.

For example, use `react-native-reanimated@4.7.1` and
`react-native-worklets@0.13.0` directly. The Roku resolver selects
Reanimated's native style helper. Neither needs React Native Web or a
companion binding.
Test the rendered view as well as its completion callback. Synchronous
UI dispatch through `runOnUISync` is unavailable on this single runtime.

## What changed in 0.88.4-rc.2

Screens, Gesture Handler, Expo Image and Expo File System now run their
own JavaScript entries. Screens keeps covered views mounted and out of
remote focus. Gesture handlers can attach but receive no touch events.
Expo Image draws through the native poster view. User file access still
rejects with `ERR_UNAVAILABLE`. Expo's object picker can return cancellation.

We compared two implementations of the same 21 libraries during the library
conversions. A platform file fills a choice
the library already makes per platform. A replacement takes over code
shared with other platforms.

| Code supplied by the companion            | Before | After |
| ----------------------------------------- | -----: | ----: |
| Replaced entries                          |      5 |     1 |
| Replaced shared files                     |      3 |     3 |
| Lines in replacements, including subpaths |  1,497 |   621 |
| Platform files                            |      4 |     4 |
| Lines in platform files                   |     53 |    53 |

We captured 27 pictures on a Streaming Stick 3840R and 26 on an Ultra
4850X, both on Roku OS 16.0.4. Across eight distinct reference ZIPs,
**all 371 comparisons** with the first build on the same device matched
byte for byte. This covers the scenes in the library example. It cannot
establish support for every operation. The original reference ZIP had
SHA-256 `7f22bbd7d85fdb9d6a3c097c1f841c6f93defe5079b1b5b08fd380b6f602f65f`.
After all four conversions and review fixes it was
`b8ba2463d4cbd519874d01105c9d2f08bfcd2b9568a385c7a290c0de4680b877`.
Each of the eight Ultra Details pictures had SHA-256
`1eff57d21773141f643aea3d6c5b0ab9f9998e420d219492838f221dd2094ad1`.

On the Stick we measured each library screen once before and once after
its conversion. Numbers are MiB. Peak used memory covers the entire
reference journey. Avoid adding changes measured on different screens.

| Library          | Anonymous before | Anonymous after | Change | Peak used before → after |
| ---------------- | ---------------: | --------------: | -----: | -----------------------: |
| Screens          |           49.176 |          50.625 | +1.449 |          70.328 → 71.543 |
| Gesture Handler  |           49.852 |          55.027 | +5.175 |          71.543 → 75.922 |
| Expo Image       |           53.750 |          53.938 | +0.188 |          75.922 → 76.027 |
| Expo File System |           53.680 |          53.945 | +0.265 |          76.027 → 76.961 |

### What still needs a replacement

- SVG needs its entry and CSS subpath. A mounted SVG can draw nothing.
  A native drawing tree needs to preserve order, transforms and inherited
  paint. Check the pixels, clipping and removal on both TVs.
- Expo Router needs a shared ExperimentalStackView file. Test split views,
  covered focus, Back and unmount before removing it. Its FontProcessor
  platform file needs a separate check with both bundlers and on a TV.
- Expo Modules Core's shared declarations import four runtime names from
  empty files. Retest when upstream emits type-only imports.
- Expo Font uses the server hook without a browser window. Keep the hook
  replacement and the loader platform file until the original hook takes
  a named face from unloaded to registered. The two other platform files
  are Expo's development socket and Linear Gradient's native view.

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

If you explicitly write `"binding": 1`, require at least
`0.88.4-rc.1` even when all your imports are older. The build checks this lower bound for handwritten
and generated peers. Packages omitting the key keep the floors of the names
and fields they use.

### Choosing a renderer peer

For example, a binding imports `SceneGraphVideo` and its ref type from
`react-native-roku/primitives`. Both names date to `0.88.4-rc.1`. If the
binding sets `source.subtitleTracks`, it needs `0.88.4-rc.2`, even if a
helper builds the source object. For a package targeting the rest of the
0.88 line, add these keys alongside the binding declaration in `package.json`.

```json
{
  "peerDependencies": { "react-native-roku": ">=0.88.4-rc.2 <0.89.0-0" },
  "peerDependenciesMeta": { "react-native-roku": { "optional": true } }
}
```

If the build says “Raise the lower bound”, check every alternative separated
by `||`. Marking the peer optional still leaves the range check in place.
Look in the named file for type imports and re-exports too. A namespace
import, `export *` or `require` with a literal module name can count every
export in that entry. Use named imports to show which names you need.

If the build only warns about the installed renderer version, compare it
with the declared range. Test against a matching version before relying on
the binding. Omitting the renderer peer skips the version checks on imports
and fields, so a clean build alone cannot tell you which versions work.

## Binding imports

The [binding API report](../build/bindingAPI.json) lists names, type signatures
and the first renderer release providing each name. The version of the API
report is independent of the manifest's binding level. `pnpm bindings:check`
checks the generated declarations against the report and
[release notes](https://github.com/react-native-roku/react-native-roku/blob/66d27d644575e75d9e40aed748f336c8e4ed221f/compatibility/binding-releases.json)
in the same checkout. Match the report’s `version` to the corresponding
entry in the notes. For example, API 1.6.0 lists renderer 0.88.4-rc.2,
while 1.7.0 and 1.8.0 list 0.88.4-rc.3. When targeting a published
renderer, use its packaged report to check each name and field.
When changing the contract, review the diff, then run
`pnpm bindings:record VERSION "NOTE"` with a new API version.

The report follows local declarations through aliases, parameter types and
base interfaces. A change to a referenced type also requires a version note.
For an unreleased change, set `RNR_BINDING_RENDERER` to the intended first
renderer version when recording the report. Keep the existing floor of an
export when adding an optional field. The report records newer fields separately.

A declared peer must cover each newer field the binding uses. The build checks
static member spellings in the binding and its relative helpers against the
imported exports, including JSX, object literals, literal keys and file-local
`const` aliases for string keys. A same-named member on another object or a
shadowed constant may also match. Keep renderer options explicit. Dynamic keys
and data supplied from outside the binding need manual review.

Use React, React Native and these stable renderer entries in a binding.
The build warns about other renderer imports in declared files and local
helpers. A computed import can evade this check.

- `react-native-roku/native` for platform types and native registration
- `react-native-roku/react-native` for React Native types and components
- `react-native-roku/primitives` for host hooks, device operations and views
- `react-native-roku/drawing` for [dynamic shapes and bitmap limits](https://github.com/react-native-roku/react-native-roku/blob/66d27d644575e75d9e40aed748f336c8e4ed221f/docs/components/DynamicSvg.md)
- `react-native-roku/image` for images
- `react-native-roku/motion` for animation
- `react-native-roku/scene` for scene types and host errors

A package cannot supply its own SceneGraph nodes or BrightScript. If a
library needs a new native capability, it must wait for a renderer release.

## Testing in Node

Use `loadBinding` only with trusted source. It bundles and executes code
in the test process. Keep it out of channel code. Install the renderer
and `esbuild@0.28.1` as development dependencies. For an unpublished
renderer, use its [local archive](getting-started.md#test-a-specific-archive).

For [the caption example](porting-a-library.md#save-a-caption-preference),
use option A and save this as `library/roku.test.mjs`. Run
`node --test roku.test.mjs` from `library/`. The test supplies only the
storage methods the factory calls. It checks that removing a preference
and failing to save one give the caller different results.

```js
import assert from "node:assert/strict";
import test from "node:test";
import { loadBinding } from "react-native-roku/testing/binding";

test("caption preference reports failed writes", async () => {
  const { modules } = loadBinding();
  const values = new Map();
  let writable = true;
  const captions = modules.RNCaptionPreference({
    storage(section) {
      assert.equal(section, "rn-caption-preference");
      return {
        async read(key) {
          return values.get(key) ?? null;
        },
        async write(key, value) {
          if (!writable) throw new Error("write refused");
          if (value === null) values.delete(key);
          else values.set(key, value);
        },
      };
    },
  });
  assert.equal(await captions.read(), null);
  await captions.write("fr");
  assert.equal(values.get("language"), "fr");
  assert.equal(await captions.read(), "fr");
  await captions.write(null);
  assert.equal(await captions.read(), null);
  writable = false;
  await assert.rejects(captions.write("es"), /write refused/);
});
```

`loadBinding()` starts in the working directory. Pass a package directory
to test another checkout. It returns that package’s selected factories in
`modules` and `components`, plus discovery `warnings`. See the
[view factory test](add-roku-support.md#run-the-behavior-in-node) for a
component example. If you see `No native factories declared`, check the
package path and declaration. A dependency’s factories, an entry file
alone and a module mapped to `null` supply no factories for this check.

Run the public import in a consumer too. To check persistence, save a
language, exit the channel and read it back after a fresh launch on the TV.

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

Views use a separate `nativeComponents` map. When a library and a companion
both supply a factory, the build reports the winner and the reason. The
override above changes only the named module. Both packages can still
contribute setup code.

- **`does not supply this name`** — Check that the selected package supplies
  the exact native name in the right map. Remove the override when you drop
  the companion. A module mapped to `null` declares absence and cannot win
  over a real factory.
- **`declared by both`** — Two libraries or two companions claim the same
  name in one map. Keep one provider of that kind. The build rejects this
  conflict before applying `nativeProviders`.
- **`Multiple installed copies`** — Check the paths in the error. Resolve
  the duplicate installations of the package declaring the binding before
  choosing a factory.

## One companion for several libraries

Put `binding` beside `libraries` under `react-native-roku`. Key each section
by the target package name. Use an optional tilde peer per tested minor,
such as `~2.2.0`. The build looks for the target from the companion’s
directory first, then from the app. Missing targets contribute nothing.
If all are missing, the build warns that it skipped the companion. An installed
version outside a readable peer range gets a warning. For a single target, `for`
with the section fields beside it is equivalent.

- `nativeModules` and `nativeComponents` map names to factories.
- `setup` runs after registration and before the app. `appManifest: true`
  includes evaluated app config in the bundle.
- `nativeFiles: false` restores plain files ahead of `.native` variants.
  See [how Roku resolves platform code](compatibility.md#how-roku-resolves-platform-code)
  for the default order and app overrides.
- `files` maps a target path without extension or platform suffix to a
  replacement, for example `{"src/device":"./roku/device.ts"}`.
- `subpaths` maps imports below the package root. `entry` replaces the root.
  Follow the [entry criteria](porting-a-library.md#when-the-javascript-entry-itself-needs-to-change).

## Review library access

Discovery follows installed dependencies, optional dependencies and peers.
A package listed only in `devDependencies` has no discovery path through
that list. Only the app’s `dependencies` count as direct for access checks.

If you see `Unapproved Roku library access`, read the provider, target and
requested changes in the error. A provider outside that direct list needs
approval for setup, app manifest access or changes to another package’s
entry, subpaths, files or `nativeFiles` order. Review the installed code.
If approved, add the **provider** name or version range to `roku.config.json`,
for example `"trustedLibraries": ["@scope/provider@~1.2.0"]`. The range
applies to the provider even when its target has a different version.

Build plugins run on the build machine. Select each by its own package
name in `buildPlugins`. Adding a trusted library does not enable its plugin.
The CLI keeps `ROKU_DEV_PASSWORD` away from plugins. `build` and `dev` remove
it from their environment, and the
[device command](getting-started.md#sideload-and-debug-on-a-roku) removes
it from the environment it passes to the build. If your own script calls the
build functions with plugins selected, unset the variable first. They refuse
to start while it is set, even if it is empty.

## Library health

Check the operation your screen needs. A package can report host coverage
for reading a value while leaving writes untested. From a renderer
checkout, point the report at the unpacked provider directory containing
`package.json` and `roku-support.json`.

```sh
pnpm library:health --packages=/path/to/unpacked-provider
pnpm library:health --packages=/path/to/unpacked-provider --json
```

The [reporter](https://github.com/react-native-roku/react-native-roku/blob/HEAD/scripts/library-health.mjs)
reads metadata without running provider code. It does not repeat tests.
Use the table to compare operations. The JSON also identifies the
provider and its version. A companion's `range` comes from its peer
declaration. Check `tested` for the exact library version when supplied.

- **tv** records a device result. Each listed device needs a model
  and OS. Check that the tested operation and device match your use.
- **host** records a host result. Verify behavior on a Roku separately.
- **unsupported** requires a `reason` describing the error. Make the
  unavailable action clear to the viewer.

For example, this `roku-support.json` illustrates two independent
operations for a fictional provider declaring `example-library`.

```json
{
  "example-library": {
    "read": { "status": "host" },
    "pick": { "status": "unsupported", "reason": "ERR_UNAVAILABLE" }
  }
}
```

If the table has only headings or the JSON is `[]`, check the directory
and whether the package shipped its support file. The reporter checks
that directory or its immediate children. A missing path or an omitted
operation supplies no evidence. An undeclared library or an empty
operation map fails validation.

### Reading the implementation class

A **binding** provides the native name the library uses. A **platform file**
fills a choice the library already makes by platform. A **replacement**
takes over shared code in an entry, subpath or file. When a library has both
kinds of files, count them separately and flag the library as a replacement.
A provider may include `roku-inventory.json` keyed by library. If present,
each reported library needs a matching `class`, a positive integer
`lines`, `tested` and a `privateImports` array of paths. Use an empty
array for no private imports. Each `platformFiles` key must match a
declared file and its path must have a Roku suffix such as `.roku.ts`.
The cost column records measured differences against the named comparison.
A dash means there is no measurement. Keep a functioning library entry
even when it costs more memory or launch time.
