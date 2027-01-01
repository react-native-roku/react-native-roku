# Upgrading react-native-roku

## Projects using the old renderer

Direct is the only renderer. Remove `RNR_ENGINE=planned` and the `engine`
setting from `roku.config.json`, then rebuild the channel. Existing explicit
`direct` settings still work. Remove `RNR_TEST_ENGINE` from test commands
and use `pnpm test` for the complete host suite. Raw `createSceneRoot` users
should return prepared fields synchronously. A promise leaves the authored
fields in place for that commit and triggers the `DIRECT_RAW_ROOT` warning.

**Using 0.88.3?** Check the [13 libraries without a replacement binding](library-support.md#does-not-load-yet)
before changing your lockfile. Five threw on the recording host and eight
still need a run. If your app needs one of those adapters, keep the exact
version `react-native-roku@0.88.3`. A range or a moving tag can pick up
the [breaking change](#migrating-to-the-platform-only-candidate).

## Inherited view styles

Starting with 0.88.4-rc.2,
`import type { ViewProps } from "react-native"` gives wrappers the same
`style` type as `View`. Remove local declarations that supplied this missing
type. The export adds no runtime code.

## Moving video integrations from the preview

Remove the `@react-native-roku/react-native-video-roku` alias and any
override for it. Install `react-native-video@6.20.0` alongside the pair below.
Import `Video` and the `VideoRef` type from `react-native-video`.
The preview companion's `/video` entry and extension props are removed.
For native fields, wrap a single view with [`SceneVideoObserver`](compatibility.md#observing-a-video-view)
from `react-native-roku/primitives`. Move `hasActiveSource()` and
`getDownloadedTimeRanges()` to its ref. Use its `onObservation`, `onLoad`
and `onBufferingProgress` callbacks in place of `onRokuVideoObservation`,
`onRokuLoad` and `onRokuBufferingProgress`. Replace `onRokuProgress` with
`onProgress` and read ranges from the observer. Remove `rokuHandle`.
The load now contains a native snapshot and optional requested
`startPosition` in seconds. Read bounded error fields on `snapshot.error`.
Track imperative replacements in the app when rendering a custom loader.

Require a renderer peer covering all [binding names and fields](library-support.md#binding-imports)
you use. Explicit binding level 1 requires at least 0.88.4-rc.1. New video
fields require 0.88.4-rc.2. A package omitting the level retains the
compatibility floor of its actual imports.

## Migrating to the platform-only candidate

Version 0.88.4 removes the library adapters bundled in 0.88.3. This is a
[beta exception](versioning.md#beta-exception-in-0884) to patch compatibility.
Save your dependencies, configuration and lockfile together for rollback.

Install the original libraries your app uses. Replace rc.0 scoped aliases and
overrides except for the CSS Interop alias. For the unpublished pair,
use the supplied `react-native-roku@0.88.4-rc.3` and
`@react-native-roku/adapters@0.88.0-rc.1` archives. In an npm app,
install both directly from their local paths.

```sh
renderer=/absolute/path/to/renderer.tgz
adapters=/absolute/path/to/adapters.tgz
npm install --save-exact "$renderer" "$adapters"
```

Keep the files available for repeat installs. Check that both packages
appear under `dependencies` and that the lockfile resolves the expected
versions. For an isolated pnpm trial, see the
[three-library starter](library-support.md#try-three-libraries-in-the-starter).

For Reanimated, remove the scoped ports and install the original packages.
Roku now resolves the library's own native style helper.

```sh
npm install --save-exact react-native-reanimated@4.7.1 react-native-worklets@0.13.0
```

Neither animation library requires a companion binding. Remove
`react-native-web` from the Roku app if you installed it only for
Reanimated. Keep it for web builds that use it.

Check the [per-library memory changes](library-support.md#what-changed-in-0884-rc2)
on your lowest-memory TV. Gesture Handler registers handlers but has no
touch input on a TV. File and Directory now load from Expo File System
itself. User file access is still unavailable. Handle rejection and picker
cancellation explicitly.

Library authors should check the [binding API](library-support.md#binding-imports).
If your package declares a renderer peer, its range must exclude releases
that lack any stable name your binding imports.

Review [the library contract](library-support.md). Remove retired adapter
flags. Keep normal library imports. Retest each operation before moving
the rest of your apps.

### Keep an existing Expo Router entry

If 0.88.3 generated `roku.config.json` from `"main": "expo-router/entry"`,
edit the existing file. Running `add` again stops at the existing config.

1. Install the original `expo-router` and the matching companion. Add
   `@react-native-roku/adapters` once to `buildPlugins` after reviewing
   the plugin. This allows it to run code during builds.
2. Keep `"entry": "expo-router/entry"` in the Roku configuration.
   Remove an old `"entryMode": "registry"` if you previously registered
   the app yourself. The generated root exports a component.
3. Check the [Roku TypeScript project](getting-started.md#expo-router)
   and run a type check. Open a detail route, return with Back and
   [check incoming links](getting-started.md#check-incoming-links).

## Security changes after 0.88.2

Keep only public configuration in builds. Review previously generated
bundles, maps and ZIPs privately. Rotate any credentials found there.
Review [existing app dependency checks](#existing-app-dependency-checks).
Review setup, manifest requests and file changes when updating dependencies.
For providers outside the app's `dependencies`, approve that access by name
or range in [trustedLibraries](library-support.md#review-library-access).
If MMKV cannot read a store, recover the original key before writing. Do not
initialize defaults or discard existing records on startup.
Use default SecureStore keys only. Named services and access groups now
fail before accessing data. Verify ownership of existing keys before reuse.
Use optional native module lookup for feature detection. Missing required
modules and unsupported operations now fail explicitly.

## Existing app dependency checks

The SDK's build tools can install affected versions of parse5, uuid, glob,
minimatch, ws and js-yaml. Run the package manager's audit after installation. For a standalone
npm or pnpm app without an existing policy, `add` supplies scoped overrides.
For an existing policy or monorepo, review and merge the relevant entries at
the workspace root. Rebuild and test other tools using the same dependencies.
Yarn and Bun projects need their own reviewed resolutions and lockfile checks.

For npm, merge into package.json.

```json
{
  "overrides": {
    "@roku-sdk/dev-tools": {
      "parse5": "8.1.1",
      "uuid": "11.1.1",
      "glob": "15.0.14",
      "minimatch": "11.0.26",
      "@istanbuljs/load-nyc-config": {
        "js-yaml": "3.15.3"
      },
      "@eslint/eslintrc": {
        "js-yaml": "4.3.3"
      }
    },
    "@roku-sdk/tooling": {
      "ws": "8.23.4",
      "chrome-remote-interface": {
        "ws": "7.5.16"
      }
    }
  }
}
```

For pnpm, merge into pnpm-workspace.yaml.

```yaml
overrides:
  "babel-plugin-jsx-dom-expressions>parse5": 8.1.1
  "jest-junit>uuid": 11.1.1
  "test-exclude>glob": 15.0.14
  "jest-runtime>glob": 15.0.14
  "jest-config>glob": 15.0.14
  "@jest/reporters>glob": 15.0.14
  "test-exclude>minimatch": 11.0.26
  "glob@15.0.14>minimatch": 11.0.26
  "@roku-sdk/tooling>ws": 8.23.4
  "chrome-remote-interface>ws": 7.5.16
  "@istanbuljs/load-nyc-config>js-yaml": 3.15.3
  "@eslint/eslintrc>js-yaml": 4.3.3
```

## React Native 0.88

Install `react-native-roku@rn-0.88` for a React Native 0.88 app. The
reviewed sources are React Native 0.88.1 and react-native-tvos 0.88.1-0. The
renderer uses React 19.3. If your app uses another React minor, `doctor`
and `build` warn that the Roku bundle will use the renderer's React. Published
0.88 builds use `rn-0.88` and prereleases use only `next`.

Roku's remote delivers focus and Select observations. A custom host can supply
the pointer and touch observations supported by `TVFocusGuideView`. Use a
packaged font face for text that relies on `fontVariationSettings`.

## React Native 0.86

For apps moving from 0.2.x, 0.3 alpha or the former 1.0 candidates, choose the
runtime line for the app's React Native minor. The 0.86 line covers React
Native 0.86.2 and react-native-tvos 0.86.2-0. Use the supplied archive for a
local qualification. The candidate tag, once published, is `next`; the
line-specific stable tag is `rn-0.86`. [API stability](api-stability.md) and the
[changelog](../CHANGELOG.md) describe the contract between upgrades.

## Steps

1. Save your manifest, lockfile and the last working channel ZIP, so you can roll
   back (see [getting started](getting-started.md#register-an-existing-react-application)).
2. Use `pnpm add react-native-roku@rn-0.88` for React Native 0.88. Use a
   supplied archive when qualifying an unpublished candidate. Use `rn-0.86`
   for React Native 0.86, with its React `~19.2.0` peer. The optional esbuild
   peer is `^0.28.1`. Use Node 24.18.1 and pnpm 11.23.0.
3. Run `pnpm run doctor`, `pnpm typecheck`, the preview and a production build.
4. Build a new channel. Several fixes below only reach a device in a rebuilt
   channel, because the Scene, `Main.brs` and native helpers are generated.
5. Sideload it and walk your main journeys on a device. Host tests do not cover
   firmware behaviour.

## From 0.86.0 to 0.86.1

Update to `react-native-roku@rn-0.86` and rebuild the channel to pick up the
renderer changes.

## Behaviour changes

### Text

- **Truncation follows React Native.** With `numberOfLines`, the last visible
  line is cut to fit before the ellipsis, even inside a word ("three fo…", not
  "three …"). Titles that used to end at a word boundary can now end mid-word.
  Update screenshots and tests that expect the old text. Plain and nested text
  wrap the same way, and line breaks keep accented letters, emoji sequences and
  flags whole.
- **`ellipsizeMode`** accepts `head`, `middle` and `clip` for single-line text.
- **System font names draw in your default font.** `fontFamily: "System"`,
  `"system-ui"`, `"sans-serif"` and Android's `"sans-serif-medium"` (and other
  suffixed names) used to fail with `C04_FONT_ASSET`; they now use
  `fonts.defaultFamily`, unless you declare a family by that name.
- **`Text` can take `onPress`.** A top-level `Text` with `onPress` or
  `onLongPress` is focusable and activates on Select, so it joins your focus
  order. `onPress` on a nested `Text` fails with a clear message.

### Lists

- **Duplicate FlatList keys warn.** Repeated keys log a `C05_LIST_KEY` warning
  instead of throwing. Fix the keys; the warning is not a supported state.
- **FlatList cells are memoized.** A scroll commit no longer re-renders every
  mounted cell. A cell renders again when its item, index, `renderItem` or
  `extraData` changes, so pass anything else it reads through `extraData`, as in
  React Native.
- **The window can lag during fast scrolling.** While rows scroll one after
  another the overscan may be up to half short or long, so a run of moves shares
  one commit. After 400 ms without scrolling the list fills the same window as
  before, matching `windowSize` at rest. The rows on screen and their neighbours
  are always mounted.

### Focus

- **`tvFocusPresentation` replaces `unstable_tvFocusPresentation`.** The new
  name is stable and takes the same value. The old name still works, logs one
  warning in a development build and stays for at least one more minor release.
  Rename it. `focusedColor` and `restingColor` are optional, given together, and
  replace the colors read from the style function. A label given without colors
  now keeps the automatic highlight; before, passing the prop turned it off.
  `TouchableOpacity` and `TouchableHighlight` do not take the prop. See
  [fast focus moves](tv-focus-performance.md).
- **The highlight is automatic.** For a `Pressable` whose `style` is a function
  and whose focused and resting results differ only in `backgroundColor`, the
  focus move shows the highlight in its first screen update. The package calls
  your style function with `{ focused: true, pressed: false }` and
  `{ focused: false, pressed: false }`, so keep it pure: no side effects and no
  reads of state that changes between calls.
- **React renders `onFocus` and `onBlur` updates afterwards.** Your handlers
  still run at once when the device reports focus, but the state they set is
  rendered from a microtask queued after the handlers have run, not at the end of
  the same call. Handlers see the same state as before. Code that enters the
  root (a key, `render`, `flush`, `refreshNative`, `whenCommitted`, `unmount`)
  renders what is waiting first, so tests that call those need no change. A test
  that reads the tree straight after a focus observation, without calling any
  of them, may need `flush` or `whenCommitted` first. An error thrown by that render is rethrown
  from a timer and stays uncaught.
- **Focus is never left nowhere.** As on tvOS and Android TV, a screen with no
  `hasTVPreferredFocus` starts with its top-left control focused, and when the
  focused control is unmounted, hidden or disabled, focus moves to the most
  recent control that was covered since it had focus and can take it again
  (the opener, after a screen or modal closes), or the top-left one. Before, nothing was focused and the remote did nothing.
  Your own `hasTVPreferredFocus` and `requestTVFocus()` still decide first. A
  screen that should have no focus must have no focusable control.
- **Rapid keys are no longer dropped.** On 0.3.0-alpha.0, a focus move whose
  render took longer than 250 ms could lose the keys pressed after it, and a
  key could also be lost while a newly mounted screen was busy (for example
  right after closing a player). Nothing to change; if you worked around it
  with delays between keys, remove them.

### Libraries

These notes describe the older bundled adapters. If you are moving on to
0.88.4, [check each import](library-support.md#does-not-load-yet) before
removing any Roku-specific implementation.

- **Common libraries now resolve to adapters.** In the Roku build, imports of
  React Navigation's helpers (`react-native-screens`,
  `react-native-gesture-handler`), `react-native-video`, `expo-video`, `expo`,
  `@react-native-community/netinfo`, `react-native-device-info`,
  `react-native-localize`, `react-native-config`,
  `react-native-linear-gradient`, `react-native-fast-image` and the Expo
  device modules use this package's adapters; the registry lists every export.
  If you wrote your own `.roku.tsx` replacements for them, you can delete those.
  A subpath of one of these packages (`react-native-screens/native-stack`)
  now stops the build with a message instead of loading native code.
- **Builds warn about native-only libraries.** A bundled package with Android or
  iOS code and no adapter gets a warning naming the file that imports it. The
  build output is otherwise unchanged.

### Scrolling and layout

- **A scroll that is not animated reaches the native tree at once.**
  `scrollTo`, `scrollToEnd` and `FlatList.scrollToOffset`, `scrollToIndex` and
  `scrollToEnd` without `animated` write the new offset in the same native
  batch as the call. `onScroll` arrives at the same time with the same values.
- **Layout uses one persistent Yoga tree.** It sends Yoga only real changes and
  matches a fresh tree in the wrapped-gap, baseline-alignment and resized-text
  cases that differed in 0.3.0-alpha.0, so a layout that depended on those
  differences now gives the result a fresh tree gives.
- **Layout runs on Yoga 2.0.1.** Wrapped `gap`, `rowGap` and `columnGap` work
  in every direction, alignment and wrap mode; before, only a wrapping row with
  `alignContent: "flex-start"` was accepted and other combinations raised
  `C03_WRAP_GAP`. A line aligned by baseline is as tall as its items' ascent
  plus descent, as before. Other edge cases follow Yoga 2.0.1. The internal
  `react-native-roku/build/yoga` export is removed.

### The channel

- **Instant resume is off by default.** Generated channels no longer set
  `sdk_instant_resume=1`: Home closes the app and the next launch starts it
  again. Set `"instantResume": true` in `roku.config.json` to keep the old
  behaviour (a suspended channel keeps its JavaScript state); on Roku OS 16, Home
  pressed while the app is still loading then leaves the resumed app hung.
- **Native tasks stop when the channel closes.** The generated `Main.brs` tells
  the Scene the channel is closing (waiting at most 250 ms), and the text raster,
  device facts and audio components stop their tasks on that signal. Rebuild to
  get this. On the Ultra, closing a channel was ended by the system, so do not
  depend on JavaScript cleanup running at close; see
  [known platform behaviour](compatibility.md#known-platform-behaviour).

## Tests and tooling

- `RecordingSceneGraph` rejects node types, field names and NaN or Infinity
  values that the pinned Roku SDK and this package do not define. Pass
  `{ strict: false }` for tests that use synthetic nodes.
- `pnpm test:device-smoke` (a script in a clone of the
  [package repository](https://github.com/react-native-roku/react-native-roku), not in your app) waits for `RNR_HOST_READY` from the current launch
  before pressing keys. Channels built with this package log it after React's
  first commit.
- `roku.config.json` accepts `"version": "MAJOR.MINOR.BUILD"` for the channel
  manifest; without it the app's `package.json` version is used.

## If something looks wrong

Compare the behaviour with the list above first. For a Roku result, include the
model, firmware and archive SHA-256 in your report, as described in
[getting started](getting-started.md#report-an-issue).
