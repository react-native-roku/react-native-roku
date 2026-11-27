# API stability

react-native-roku is before 1.0. Every subpath in the `exports` field of
`package.json` belongs to one of three classes: **stable**, **experimental** or
**internal**. `compatibility/public-api.json` records the class, the audience,
the document that describes the export and a one-line summary. In a clone of
the [package repository](https://github.com/react-native-roku/react-native-roku), `pnpm check:fast`
fails when an export has no class or when a class names an export that no
longer exists.

Every class covers only the documented subset. A stable export does not mean
the complete upstream React Native API is implemented; see the
[compatibility boundary](compatibility.md) for what each adapter supports.

## What each class promises during 0.x

| Class        | Patch release (0.3.x)          | Minor release (0.3 to 0.4)                       |
| ------------ | ------------------------------ | ------------------------------------------------ |
| stable       | No breaking changes            | Breaking changes only after a deprecation period |
| experimental | No intentional breaking change | May change without a deprecation period          |
| internal     | May change without notice      | May change or be removed without notice          |

**Stable** exports are what a normal application needs: the React Native
subset, the bundler and Metro integration, the SDK host entry, test and preview
scene graphs, and the base TypeScript configuration. Code that uses only stable
exports should keep compiling and running across patch releases, and across a
minor release once deprecation warnings are resolved.

**Experimental** exports are documented and usable, but their shape is still
moving. They include the aliases for third-party libraries such as `expo-image`
and `react-native-svg`, whose upstream APIs change on their own schedule, and
the lower-level helpers for custom hosts and build pipelines. Every breaking
change is listed in the changelog. Import an alias through its library name
(`expo-image`, not `react-native-roku/image`) so that your bundler and
TypeScript configuration stay the only place that decides which implementation
is used.

**Internal** exports exist so that the package's own CLI, build helpers and
generated SDK code can reach each other through normal package resolution. They
can change in any release, including a patch release. If you rely on one, pin
an exact version and open an issue describing what you need, so that it can get
a supported entry.

## Deprecations

A stable API is deprecated before it is removed or changed incompatibly:

1. The declaration gets a `@deprecated` JSDoc tag naming the replacement, so
   editors show the warning.
2. The changelog lists it under the release that deprecates it, and its summary
   in `compatibility/public-api.json` names the replacement.
3. It keeps working for at least one more minor release.
4. A later minor release removes or changes it, and the changelog says so.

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

## Versions and npm tags

Before 1.0 a breaking change increments the minor version and patch releases
keep the documented contracts. Prereleases such as `0.3.0-alpha.0` are
snapshots for early testing: anything may change between two prereleases of the
same version. They are published under the npm `next` tag; other 0.x releases
use the `preview` tag. Published versions never change. A 1.0 release also
needs the qualified release policy and device evidence described in
[maintenance](maintenance.md#versions-and-releases).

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

`react` and `esbuild` are peer dependencies with ranges that start at the tested
versions: React `~19.2.8` (the bundled reconciler pairs with React 19.2) and
esbuild `^0.28.1`. esbuild is optional for applications that only use the Metro
integration; the CLI and `rokuPlugin` need it. `pnpm run doctor` accepts any
version in those ranges and names the tested version when yours differs.

`typescript` is a regular dependency because the build helpers parse source
with it while your application builds: they prepare Yoga's bindings and Intl
data for Hermes, rewrite Metro modules and audit compatibility. It is installed
under the name `typescript` from `@typescript/typescript6` and is used only as a
parser; it does not type-check your code. With pnpm it stays private to this
package. With a flat `node_modules` it can be hoisted to the top level only when
your project does not declare its own `typescript`.

## Export list

### Stable

| Export            | Summary                                                                |
| ----------------- | ---------------------------------------------------------------------- |
| `.`               | Package entry: renderer roots, input events and host error/port types. |
| `./react-native`  | The React Native subset that applications import as `react-native`.    |
| `./build/esbuild` | `rokuPlugin`, the bundler integration for applications.                |
| `./metro`         | `withRoku` and `withRokuBabelTransformer` for existing Metro configs.  |
| `./sdk-host`      | `createRokuHost`, the entry for SDK host code.                         |
| `./testing`       | `RecordingSceneGraph` for application tests without a device.          |
| `./preview`       | `CanvasSceneGraph` for browser and Node previews.                      |
| `./tsconfig`      | Base TypeScript configuration that application code extends.           |
| `./package.json`  | Package metadata.                                                      |

### Experimental

| Group               | Exports                                                                                                                                                                                                           |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Library aliases     | `./expo-router`, `./svg`, `./reanimated`, `./worklets`, `./image`, `./linear-gradient`, `./safe-area`, `./async-storage`, `./secure-store`, `./crypto`, `./expo-constants`, `./expo-linking`, `./expo-status-bar` |
| Application helpers | `./media`, `./web`, `./intl/en`                                                                                                                                                                                   |
| Custom hosts        | `./application`, `./app-registry`, `./host`, `./scene`, `./services`, `./graphics`, `./vector`, `./text-raster`, `./fonts`, `./system`, `./router`                                                                |
| Testing             | `./testing/node`                                                                                                                                                                                                  |
| Custom pipelines    | `./build`, `./build/project`, `./build/frontend`, `./build/dev`, `./build/environment`, `./build/assets`, `./build/compatibility`, `./build/device`                                                               |

### Internal

`./text`, `./text-raster-cache`, `./sdk`, `./sdk-text`, `./sdk-text-raster`,
`./sdk-services`, `./sdk-web`, `./sdk-device-facts`, `./keys`, `./timers`,
`./registry-storage`, `./interop/nativewind`, `./svg-key`, `./native/manifest`,
`./build/yoga`, `./build/nativewind`, `./build/surfaces`, `./build/resolution`
and `./build/dev-workspace`.

`TextMetricProvider`, `TextMetrics` and the common SceneGraph port types are
also exported from the stable package entry, so applications do not need the
internal text export for them.
