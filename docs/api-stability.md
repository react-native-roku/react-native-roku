# API stability

react-native-roku versions follow React Native minors (`0.86.x` supports React
Native 0.86; see [versioning](versioning.md)). Every subpath in the
`exports` field of `package.json` belongs to one of three classes:
**stable**, **experimental** or **internal**. `compatibility/public-api.json`
records the class, the audience, the document that describes the export and a
one-line summary. In a clone of the
[package repository](https://github.com/react-native-roku/react-native-roku), `pnpm check:fast`
fails when an export has no class, when a class names an export that no longer
exists, or when the stable set changes without a matching edit to the test that
lists it.

Every class covers only the documented subset. A stable export does not mean
the complete upstream React Native API is implemented; see the
[compatibility boundary](compatibility.md) for what each adapter supports. A
stable export also does not mean every feature behind it has run on a device;
the [device evidence](compatibility.md#device-evidence) says what has.

## What each class promises in 1.x

| Class        | Patch release (1.0.x)          | Minor release (1.0 to 1.1)                   | Major release (1.x to 2.0)     |
| ------------ | ------------------------------ | -------------------------------------------- | ------------------------------ |
| stable       | No breaking changes            | No breaking changes; may add to the API      | May break, after a deprecation |
| experimental | No intentional breaking change | May change; the changelog lists every change | May change or be removed       |
| internal     | May change without notice      | May change or be removed without notice      | May change without notice      |

**Stable** exports are what a normal application needs: the React Native
subset, the bundler and Metro integration, the SDK host entry, the code that a
generated application imports (the application launcher, the app registry, the
host and scene types, native registration, the native system state and the image source types), the
test and preview scene graphs, and the base TypeScript configuration. Code that
uses only stable exports keeps compiling and running across every 1.x release.
Only a new major version removes a stable export or changes its documented
behavior incompatibly. A stable export may gain new optional members in a minor
release.

The promise covers the documented subset of each export, not every property of
the upstream API it mirrors. Where an adapter marks an operation as
unsupported, it keeps failing only where a made-up answer would make the app act
wrongly (see the [failure policy](failure-policy.md)); every other unsupported
or approximate feature degrades with one development warning, and making it
work more fully is not a breaking change. Replacing a thrown error with a
fallback is not a breaking change either. A bug fix that makes the package match its documentation or React
Native's behavior more closely is not a breaking change either, and the
changelog lists it.

**Experimental** exports are documented and usable, but their shape is still
moving. They include audio and lower-level helpers
for custom hosts and build pipelines. An experimental export can change
in a minor release. Every such change is listed in the changelog. Third-party
libraries own their APIs and types. Video views and observations exported by
`react-native-roku/primitives` are covered by binding level 1.
Use normal library imports and install a
[companion](library-support.md) if the library needs a binding.

**Internal** exports exist so that the package's own CLI, build helpers and
generated SDK code can reach each other through normal package resolution. They
are not public. They can change in any release, including a patch release. If
you rely on one, pin an exact version and open an issue describing what you
need, so that it can get a supported entry.

Some stable types name types from experimental subpaths. `NativeRootOptions`
(exported from `.`) refers to the types of `./services`, `./vector`,
`./graphics` and `./text-raster`. Those types are covered by the experimental
promise, so a change to one of them can reach an application that builds its own
host. Applications that use `createRokuHost` or the generated entry are not
affected.

## Deprecations

A stable API is deprecated before a major release removes or changes it:

1. The declaration gets a `@deprecated` JSDoc tag naming the replacement, so
   editors show the warning.
2. The changelog lists it under the release that deprecates it, and its summary
   in `compatibility/public-api.json` names the replacement.
3. It keeps working for the rest of that major version and for at least one
   more minor release.
4. The next major release removes or changes it, and the changelog says so.

Moving a stable export to experimental or internal counts as a breaking change
and follows the same steps. Promoting an export to stable is recorded in the
changelog. A security or data-loss fix may skip the waiting period when no safe
compatible option exists; the changelog explains why.

## Focus presentation props

- `tvFocusPresentation` on `Pressable` is stable.
- `unstable_tvFocusPresentation` is a deprecated alias of it.

`tvFocusPresentation` (`{ label?, focusedColor?, restingColor? }`, the type
`TVFocusPresentation`) is part of the stable `react-native-roku/react-native`
export. Which moves are presented early is a performance behavior that may
widen, but a move that is presented keeps writing the same fields, and a move
that does not qualify keeps working through the ordinary path. See
[fast focus moves](tv-focus-performance.md).

`unstable_tvFocusPresentation` was the name of the same prop before it was
stable. It still works, logs one warning in a development build and carries
`@deprecated` in its declaration. It stays for at least one more minor release
(see the steps above).

## Experimental options of stable exports

These are experimental although the export that carries them is stable. They
may change in a minor release, and the changelog lists every change.

- `focusEngine` in `roku.config.json` and in the options of `createRokuHost`
  (`react-native-roku/sdk-host`), the `FocusRouter` native component
  (`RNRFocusRouter`) and the key route that `NativeRemoteEvent` carries from it:
  render-thread focus. See [render-thread focus](tv-focus-performance.md#render-thread-focus-experimental).
- `tvFocusPresentation.presence` and the type `TVFocusPresence` of
  `react-native-roku/react-native`: Views whose opacity or visibility follows a
  Pressable's focus. The rest of `tvFocusPresentation` stays stable.
- `tvFocusScrollPlan` on `ScrollView` and `FlatList` and the type
  `TVFocusScrollTarget`: the scroll offset the application wants when a
  descendant gains focus, also executed on the render thread by the focus engine.

## Versions and npm tags

Published versions never change. A stable release uses its line's npm tag
(`rn-0.86` or `rn-0.88`), and `latest` points to the recommended stable
release. A published prerelease uses only `next`. Anything may
change between prereleases of the same version. Within a line, a patch
(0.86.0 to 0.86.1) breaks no stable export and lists any experimental change in
the changelog; a new line (0.86.x to 0.88.0) may break a stable export only where
React Native removed or changed the API, and the compatibility diff says so.
`pnpm release:check` fails when `publishConfig.tag` in `package.json` is not the
tag for the version.

`build/release.mjs` also refuses to release version 1.0 or later unless
`config/release.json` has `phase: "qualified"` and `release-evidence/device.json`
names the release commit and the SHA-256 of the archive, as described in
[maintenance](maintenance.md#versions-and-releases). A release that fails this
check does not become stable by being tagged.

Each packed archive contains `provenance.json` with the source commit, the
release tag (if any), whether the working tree was clean, and whether it was
packed as a release, a local snapshot or a development build.

## TypeScript

The package ships its TypeScript source, which bundlers and the Roku SDK
compile, together with declaration files generated when the package is packed
(`dist/types`). Public exports point to declarations through their `types`
condition. The base configuration maps only `react-native`. Libraries own their
declarations, including platform-specific additions. Keep `skipLibCheck` enabled.

In that repository, `pnpm check:package` compiles two small consumers with `strict`,
`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` and `skipLibCheck`: a
React consumer that imports every frontend export, and an SDK consumer that
imports `sdk-host` under the Roku SDK configuration. Neither reads this
package's source. The Roku SDK packages themselves ship TypeScript source, so
SDK code still checks their files under your flags; with
`exactOptionalPropertyTypes`, `@roku-sdk/solid` 2.19.1 reports one error of its
own.

Because the React Native path points at declarations, bundle frontend code with
`rokuPlugin` or `withRoku`. A bundler that applies tsconfig `paths` on its own
would find declaration files instead of code.

## Dependencies

The 0.88 renderer is pinned to React 19.3.0.
When an app resolves an incompatible React version, Roku builds use the
renderer’s React by default and report the selection in the build and in
`doctor`. The 0.86 line accepts React `~19.2.0`.
The esbuild peer accepts `^0.28.1`. esbuild is optional for applications that only
use the Metro integration. The esbuild frontend and `rokuPlugin` require it.

`typescript` is a regular dependency because the build helpers parse source
with it while your application builds: they prepare Intl data for Hermes, rewrite Metro modules and audit compatibility. It is installed
under the name `typescript` from `@typescript/typescript6` and is used only as a
parser; it does not type-check your code. With pnpm it stays private to this
package. With a flat `node_modules` it can be hoisted to the top level only when
your project does not declare its own `typescript`.

## Export list

### Stable

- `.` Package entry: renderer roots, input events and the host error and port types.
- `./react-native` The supported React Native subset that applications import as react-native. tvFocusPresentation.presence and tvFocusScrollPlan are experimental.
- `./scene` SceneGraph port types for custom hosts; the common ones are also exported from the package entry.
- `./testing` RecordingSceneGraph for application tests without a device.
- `./testing/binding` Load a library's native factories in Node.
- `./testing/node` Node text, HTTP and image-source adapters for tests.
- `./preview` CanvasSceneGraph for browser and Node previews.
- `./system` NativeSystemState, the store of system facts that hosts publish.
- `./package.json` Package metadata.
- `./image` SceneGraph images with the deprecated 0.88 image helpers retained for compatibility.
- `./build/esbuild` rokuPlugin, the documented bundler integration for applications.
- `./sdk-host` createRokuHost, the documented entry for SDK host code. Its focusEngine option is experimental.
- `./tsconfig` Base TypeScript configuration that application code extends.
- `./host` React-side host port types for custom hosts.
- `./app-registry` Application registration, lookup, and interactive startup dialog beacons.
- `./native` registerNativeModule, declareNativeModuleAbsent, registerNativeComponent, provideAppManifest, runNativeSetup and RokuPlatform: how an installed library or companion supplies its own Roku native module, native view or setup by name.
- `./application` mountApplication and mountRegisteredApplication for custom launchers.
- `./metro` withRoku and withRokuBabelTransformer for existing Metro configurations.
- `./motion` Frame clock, reactive values and timing shared by native controls and animation backends.
- `./primitives` Host hooks, native styles, launch state and capability diagnostics for library implementations.
- `./drawing` Shape encoding, dynamic drawing and atlas lookup for vector components.

### Experimental

- `./text-raster` Text raster port types for custom hosts.
- `./vector` SVG atlas types for custom hosts.
- `./graphics` Native graphics port types and surface helpers for custom hosts.
- `./services` Device service port types for custom hosts.
- `./media` SceneGraphAudio; documented, but the audio surface is still growing.
- `./web` Portable web runtime installation for hosts and previews.
- `./linear-gradient` SceneGraph gradient rendering.
- `./crypto` Host random bytes and digest operations.
- `./fonts` FontResources for custom preview hosts.
- `./build` Adapter resolution and native helper preparation for custom pipelines.
- `./build/project` Project builders and SDK entry generation documented for custom pipelines; the CLI uses the same functions.
- `./build/dev` Development server for custom preview systems.
- `./build/environment` Build profiles, toolchain data and doctor checks.
- `./build/compatibility` auditCompatibility for application import review.
- `./build/device` Node device helper for ECP requests and developer screenshots.
- `./intl/en` English Intl data for applications that format dates and numbers.
- `./build/frontend` Lower-level frontend and Metro refresh builders for custom pipelines.
- `./build/assets` Image asset packaging for custom pipelines.

### Internal

- `./text` Text layout engine; its types are also exported from the package entry.
- `./text-raster-cache` Raster cache used by the SDK host and previews.
- `./sdk` SDK SceneGraph port composed by createRokuHost.
- `./sdk-text` SDK text metrics composed by createRokuHost.
- `./sdk-text-raster` SDK text raster transport composed by createRokuHost.
- `./timers` Native timer and animation-frame installation used by hosts.
- `./sdk-services` SDK device services composed by createRokuHost.
- `./keys` Remote key session used by the native root and SDK host.
- `./sdk-web` SDK web transport composed by createRokuHost.
- `./sdk-device-facts` SDK device facts composed by createRokuHost.
- `./svg-key` SVG shape key shared by the runtime and the build.
- `./registry-storage` Registry-backed storage used by the SDK host services.
- `./build/surfaces` Surface asset generation used by the project builders.
- `./native/manifest` Native component manifest read by the build.
- `./build/resolution` Source variant resolution used by rokuPlugin and withRoku.
- `./build/dev-workspace` Development workspace lifetime used by the development server.

### Build plugins

A library can expose a Node module through `react-native-roku.buildPlugin` in its
manifest. This module runs during the build only when the application explicitly
lists the package in `roku.config.json`. Treat this like any other trusted build
script. Installation alone only supplies declarative bindings.
Before loading any selected plugin, the build checks all selected paths and
binding levels, including those of development dependencies. A mismatched
renderer peer produces a warning.
A plugin can export a synchronous `buildWarnings({ metafile, root, fonts, bundledFontFamily })`
hook returning an array of warning strings after bundling. For example,
the companion uses it to check literal font names requested through `expo-font`.

```json
{
  "name": "Catalog",
  "entry": "expo-router/entry",
  "buildPlugins": ["@react-native-roku/adapters", "react-native-css-interop"],
  "sharedPackages": ["@tanstack/react-query"]
}
```

The companion discovers routes and creates the entry for Expo Router.
Expo Router owns navigation.
CSS Interop supplies the esbuild transform for NativeWind 4 projects. Metro uses
the application's own Metro setup. Omit plugins you do not use. A context library
can opt into deduplication through the app's `sharedPackages` list. Automatic
sharing requires matching versions and no peers other than React.
