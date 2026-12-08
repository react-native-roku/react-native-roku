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
host and scene types, the native system state and the image source types), the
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
moving. They include the aliases for third-party libraries such as
`react-native-svg` and `expo-router`, whose upstream APIs change on their own
schedule, the video and audio surface, and the lower-level helpers for custom
hosts and build pipelines. An experimental export can change in a minor
release; every such change is listed in the changelog. Import an alias through
its library name (`expo-image`, not `react-native-roku/image`) so that your
bundler and TypeScript configuration stay the only place that decides which
implementation is used.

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

Published versions never change. A stable release (no prerelease suffix) is
published under the npm `latest` tag, and every version of a line also gets the
line's tag (`rn-0.86`). A prerelease such as `0.86.0-rc.1` or `0.87.0-next.0` is a
snapshot for early testing: anything may change between two prereleases of the
same version, and it is published under the `next` tag. Within a line, a patch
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
(`dist/types`). The `types` condition of every TypeScript export and the
adapter paths in `react-native-roku/tsconfig` point at those declarations, so
your compiler checks only your own code, with your own flags. Keep
`skipLibCheck` enabled.

In that repository, `pnpm check:package` compiles two small consumers with `strict`,
`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` and `skipLibCheck`: a
React consumer that imports every frontend export, and an SDK consumer that
imports `sdk-host` under the Roku SDK configuration. Neither reads this
package's source. The Roku SDK packages themselves ship TypeScript source, so
SDK code still checks their files under your flags; with
`exactOptionalPropertyTypes`, `@roku-sdk/solid` 2.19.1 reports one error of its
own.

Because the adapter paths point at declarations, bundle frontend code with
`rokuPlugin` or `withRoku`. A bundler that applies tsconfig `paths` on its own
would find declaration files instead of code.

## Dependencies

The React peer accepts `~19.2.0`, including the React 19.2.3 used by React Native
0.86 templates. The renderer's pinned and tested React version is 19.2.8.
The esbuild peer accepts `^0.28.1`. esbuild is optional for applications that only use the Metro
integration; the CLI and `rokuPlugin` need it. `pnpm run doctor` accepts any
version in those ranges and names the tested version when yours differs.

`typescript` is a regular dependency because the build helpers parse source
with it while your application builds: they prepare Intl data for Hermes, rewrite Metro modules and audit compatibility. It is installed
under the name `typescript` from `@typescript/typescript6` and is used only as a
parser; it does not type-check your code. With pnpm it stays private to this
package. With a flat `node_modules` it can be hoisted to the top level only when
your project does not declare its own `typescript`.

## Export list

### Stable

| Export            | Summary                                                                                   |
| ----------------- | ----------------------------------------------------------------------------------------- |
| `.`               | Package entry: renderer roots, input events and host error/port types.                    |
| `./react-native`  | The React Native subset that applications import as `react-native`.                       |
| `./build/esbuild` | `rokuPlugin`, the bundler integration for applications.                                   |
| `./metro`         | `withRoku` and `withRokuBabelTransformer` for existing Metro configs.                     |
| `./sdk-host`      | `createRokuHost`, the entry for SDK host code.                                            |
| `./application`   | `mountApplication` and `mountRegisteredApplication` for launchers; generated apps use it. |
| `./app-registry`  | Registered application lookup; generated apps use it.                                     |
| `./host`          | React-side host port types, including the options of `createRokuHost`.                    |
| `./scene`         | SceneGraph port types for custom hosts.                                                   |
| `./system`        | `NativeSystemState`, the system facts store.                                              |
| `./image`         | Image source types and the `Image` implementation behind the `expo-image` alias.          |
| `./testing`       | `RecordingSceneGraph` for application tests without a device.                             |
| `./testing/node`  | Node text, HTTP and image-source adapters for tests.                                      |
| `./preview`       | `CanvasSceneGraph` for browser and Node previews.                                         |
| `./tsconfig`      | Base TypeScript configuration that application code extends.                              |
| `./package.json`  | Package metadata.                                                                         |

### Experimental

| Group               | Exports                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Library aliases     | `./expo-router`, `./svg`, `./reanimated`, `./worklets`, `./linear-gradient`, `./safe-area`, `./screens`, `./gesture-handler`, `./async-storage`, `./clipboard`, `./encrypted-storage`, `./secure-store`, `./permissions`, `./crypto`, `./expo-constants`, `./expo-linking`, `./expo-status-bar`, `./expo-font`, `./expo-splash-screen`, `./expo-keep-awake`, `./expo-web-browser`, `./flash-list`, `./expo-asset`, `./video`, `./sound`, `./netinfo`, `./react-native-linear-gradient`, `./masked-view`, `./fast-image`, `./device-info`, `./localize`, `./expo-device`, `./expo-application`, `./expo-localization`, `./expo`, `./expo-video`, `./webview`, `./maps`, `./google-cast`, `./youtube-iframe`, `./skia`, `./share`, `./keyboard-controller`, `./lottie`, `./pager-view`, `./slider`, `./reanimated/package.json`, `./worklets/package.json`, `./expo-modules-core`, `./expo-devtools`, `./expo-install-global`, `./expo-router-global-state`, `./get-random-values`, `./mmkv`, `./watermelon-sqlite`, `./expo-router-react-navigation`, `./expo-router-head`, `./expo-router-native-tabs`, `./expo-router-ui`, `./keyevent`, `./gesture-handler-swipeable`, `./nitro-modules`, `./svg-css` |
| Application helpers | `./media`, `./web`, `./intl/en`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Custom hosts        | `./services`, `./graphics`, `./vector`, `./text-raster`, `./fonts`, `./router`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Custom pipelines    | `./build`, `./build/project`, `./build/frontend`, `./build/dev`, `./build/environment`, `./build/assets`, `./build/compatibility`, `./build/device`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

### Internal

`./text`, `./text-raster-cache`, `./sdk`, `./sdk-text`, `./sdk-text-raster`,
`./sdk-services`, `./sdk-web`, `./sdk-device-facts`, `./keys`, `./timers`,
`./registry-storage`, `./interop/nativewind`, `./svg-key`, `./native/manifest`,
`./build/nativewind`, `./build/surfaces`, `./build/resolution`
and `./build/dev-workspace`.

`TextMetricProvider`, `TextMetrics` and the common SceneGraph port types are
also exported from the stable package entry, so applications do not need the
internal text export for them.
