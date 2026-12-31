# react-native-roku

Independent SceneGraph renderer for React Native on Roku. This project has no affiliation with Roku, Inc., Meta Platforms, Inc., or the React Foundation.

[Build a Roku app with React Native](https://react-native-roku.dev/) · [Quickstart](https://react-native-roku.dev/docs/getting-started/) · [Check an existing app](https://react-native-roku.dev/docs/compatibility/) · [Device walkthrough](https://react-native-roku.dev/examples/roku-tv-app/)

Write your TV screen in TypeScript. The renderer turns supported React Native
components into Roku SceneGraph nodes. Preview the screen in your browser,
then sideload a ZIP to run the app on your TV.

**Experimental · Roku OS 16+** · Roku's [RSG 2.0 SDK beta](https://developer.roku.com/dev/docs/rsg-sdk-standing-docs-getting-started-first-app)
allows development and sideloading. Streaming Store submission is unavailable during the beta.

## Start a new Roku app

Use Node 24.18.1 and pnpm 11.23.0. You can try this without a Roku.

```sh
npx --yes react-native-roku@rn-0.88 init my-roku-app
cd my-roku-app
pnpm install
pnpm run doctor
pnpm typecheck
pnpm dev
```

Open the URL printed by the terminal. The starter opens the catalog.
If you installed 0.88.1 or 0.88.2-rc.2, change `entry` in `roku.config.json`
from `src/App.tsx` to `src/Catalog.tsx` and save.
Use the arrow keys to move through the grid. Press Enter to open a route.
Open its information dialog, then go back twice. Look for the highlight on the
same card at the same scroll position.

[![Catalog focus on a Roku Streaming Stick](https://raw.githubusercontent.com/react-native-roku/react-native-roku/main/docs/images/catalog-stick.jpg)](https://github.com/react-native-roku/react-native-roku/blob/main/docs/images/catalog-walkthrough.mp4)

[See the grid, detail, dialog and return to card 32](https://github.com/react-native-roku/react-native-roku/blob/main/docs/images/catalog-walkthrough.mp4)
in five screenshots from a Streaming Stick running RC2. The sequence uses two
seconds per image.

Stop the preview with Ctrl+C. Run `pnpm build` for `dist/roku-app.zip`.
[Set up your device](https://github.com/react-native-roku/react-native-roku/blob/main/docs/getting-started.md#sideload-and-debug-on-a-roku)
before running `pnpm run device`. Sideloading replaces the developer channel.

| Goal                              | Start here                                                                                                                                                                   |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Build with React Native 0.88      | Use `rn-0.88` to stay on the 0.88 line.                                                                                                                                      |
| Review earlier device results     | [RC2 results and open checks](https://github.com/react-native-roku/react-native-roku/blob/main/docs/releases/0.88.2-rc.2.md)                                                 |
| Bring an Expo or React Native app | [Add Roku](#add-roku-to-your-react-native-app) and [check your imports](https://github.com/react-native-roku/react-native-roku/blob/main/docs/examples.md#existing-expo-app) |
| Explore TV examples               | [Focus, navigation, forms and playback](https://github.com/react-native-roku/react-native-roku/blob/main/docs/examples.md)                                                   |
| Check a dependency                | [Compatibility by API and library](#what-works-on-a-roku)                                                                                                                    |

## Status and limits

- **The Roku SDK is a beta.** react-native-roku builds on Roku's RSG 2.0 SDK,
  which Roku offers as a public beta. Each release pins one exact SDK version.
- **No store publishing yet.** Roku's
  [SDK guide](https://developer.roku.com/dev/docs/rsg-sdk-standing-docs-getting-started-first-app)
  says that apps built with RSG 2.0 cannot be published to the Roku Streaming
  Store during the SDK beta. You can build, sideload and test on your own
  devices. See the
  [certification checklist](https://github.com/react-native-roku/react-native-roku/blob/HEAD/docs/roku-certification.md).
- **Roku OS 16.0 or later** is required on the device.
- **Trademarks.** Roku is a registered trademark of Roku, Inc. React Native is
  a trademark of Meta Platforms, Inc. react-native-roku is an independent
  project, not affiliated with, endorsed by or sponsored by Roku, Inc. or Meta
  Platforms, Inc.

Run your React Native app on Roku TVs and streaming players. react-native-roku
renders React Native components (React 19) to Roku's own SceneGraph nodes, lays
them out with Yoga and moves remote focus the way tvOS and Android TV do. Your
code keeps its `react-native` imports; `Platform.OS` is `"roku"`, and a file
ending in `.roku.tsx` replaces its shared version where Roku needs something
different.

It is not all of React Native: a Roku runs no Android or iOS code, so a library
with native code needs a Roku version (see [libraries](#libraries)). Versions
follow React Native minors. For React Native 0.88 apps, install
`react-native-roku@rn-0.88`. The 0.86 line stays available as
`react-native-roku@rn-0.86` for React Native 0.86 apps. See
[versioning](docs/versioning.md) for the release tags.

Roku builds use the app’s React when it is in the supported range. With an
older React, the build warns and uses the renderer’s pinned React 19.3.0 for
the app, its libraries, JSX runtimes and the reconciler. Set `"rendererReact": false`
in `roku.config.json` to retain the app’s version or `true` to select the pinned
version explicitly.

Roku firmware fetch may follow redirects without reporting them. In that case
`response.url` is the requested URL and `response.redirected` is false. On the
firmware transport, `redirect: "error"` rejects before sending the request.

## Add Roku to your React Native app

Start with [the Expo guide](https://react-native-roku.dev/docs/expo/) or
[the react-native-tvos guide](https://react-native-roku.dev/docs/react-native-tvos/).
For a React Native 0.88 project, check your imports before making changes.

```sh
npx --yes react-native-roku@rn-0.88 audit
```

The audit reads your source. Check the [API and library matrix](https://react-native-roku.dev/docs/compatibility/)
for limitations, then test the screens you depend on with a remote.

Match your app’s React Native version. Use `react-native-roku@rn-0.88` for
React Native 0.88 and React 19.3. Use `react-native-roku@rn-0.86` for React
Native 0.86 and React 19.2, including the Expo SDK 57 `with-tv` template.

You need Node 24.18.1 or later and a Roku in
[developer mode](docs/getting-started.md#sideload-and-debug-on-a-roku). In the
root of a React Native or react-native-tvos app, with npm, Yarn, pnpm or Bun:

```sh
npx --yes react-native-roku@rn-0.88 add
npm install
npm run roku:doctor
npm run roku:build
```

The example uses npm. For Yarn, pnpm or Bun, use your project's package manager
for the install and scripts. Yarn projects need the `node-modules` linker.
See [installing with Expo's React version](docs/getting-started.md#installing-with-expos-react-version)
for the Expo templates and the renderer's React selection.

`add` writes `roku.config.json` for your app entry, adds missing
`react-native-roku`, `esbuild` and `@types/react` dependencies, and sets up the Roku scripts and build output ignores. It leaves
installation to you. Standalone npm and pnpm projects without dependency
policies also receive [scoped SDK overrides](docs/upgrading.md#existing-app-dependency-checks).
Review the changes before installing and audit the lockfile.
`npm run roku:build` writes the channel ZIP without a
device. `roku:run` builds, sideloads and launches the channel. Run `roku:dev`
and open the URL it prints for a browser preview that reloads as you edit.

What to expect when you port an app:

- **Focus.** Something is always focused, the remote moves between focusable
  controls such as `Pressable` and `TextInput`, and closing a screen returns
  focus to the control that opened it. An app built for tvOS or Android TV
  ports most easily.
- **Fonts.** Roku has no system fonts, so list your font files in
  `roku.config.json`.
- **Text color.** New Roku setups draw black text on a light background. An
  existing `roku.config.json` without `colorDefaults` keeps white unset text. Set
  `"colorDefaults": "light"` to adopt the new default. An explicit text `color`
  takes precedence.
- **Native libraries.** The build names any library with Android or iOS code
  that has no Roku version, and the file that imports it.
- **Startup.** The Roku parses all of an app's JavaScript at launch, and
  every module the entry imports runs before the first screen. Load the
  screens a viewer does not see first with `React.lazy`
  ([start fast in a large app](docs/getting-started.md#start-fast-in-a-large-app)).
  With `"bundler": "metro"`, modules also load on first use (Metro's inline
  requires); the build warns if your Metro configuration turns that off, as
  Expo's default does.
- **Iteration.** The browser preview reloads as you save; the Roku itself needs
  a build and sideload.

[Getting started](docs/getting-started.md#add-roku-to-an-existing-app) covers
entries, Expo apps, pnpm and porting react-native-tvos screens. Moving from 0.2
or 0.3.0-alpha.0? Read [upgrading](docs/upgrading.md).

The default Direct engine applies committed React changes to SceneGraph. The
Planned engine creates a separate operation list before applying it. To use
Planned for a build,
set `RNR_ENGINE=planned` or add `"engine": "planned"` to `roku.config.json`.
The environment setting takes precedence. The planned engine is deprecated
and remains available as a rollback in 0.88. The next release removes it. Existing
`RNR_EXPERIMENTS=direct-commit` settings can be removed.

## Libraries

Many JavaScript-only libraries work unchanged. A library with native code calls Java
or Kotlin on Android and Objective-C or Swift on iOS, and a Roku can run none
of that, so it works only through an adapter: a Roku version of its JavaScript
API built on Roku's own nodes, which the build substitutes so your imports stay
the same. Adapters exist for React Navigation (with `react-native-screens` and
`react-native-gesture-handler`), `react-native-video`,
`@react-native-community/netinfo`, `react-native-linear-gradient`,
`react-native-fast-image`, `@react-native-async-storage/async-storage`,
`react-native-safe-area-context`, `react-native-svg`, `react-native-reanimated`,
`react-native-device-info`, `react-native-localize`, `react-native-config` and
several Expo modules; the [registry](compatibility/registry.json) lists each
export. Options Roku cannot support fail with an error that says so.

For any other native library, give Roku its own version in a `.roku.tsx` file
next to the importing file, or point the package at a file of yours with
`"modules"` in `roku.config.json`. Capabilities Roku does not have, such as a
camera, Bluetooth, biometrics, push notifications, a web view or GPU drawing
(Skia), cannot be adapted. [More on libraries](docs/getting-started.md#libraries-with-android-or-ios-code).

## What has been tested

<!-- compatibility:status:start -->

Runs React Native 0.88 apps on Roku. Release 0.88.1 results. All 14 of our [open-source test apps](https://github.com/react-native-roku/react-native-roku/blob/HEAD/compatibility/north-star/README.md) passed on a Roku Ultra and a Roku Streaming Stick. 87 of 102 core React Native APIs work, most with limits; 13 are accepted and do nothing, and 2 throw a clear error. All 66 covered libraries import and build. 25 work, most with limits; 39 work except for APIs that throw a clear error when used; 2 are unavailable. 26 of the 66 have been checked on a Roku Ultra, the others only in host tests. [See what works](#what-works-on-a-roku).
<!-- compatibility:status:end -->

The [compatibility matrix](docs/compatibility.md) lists supported React Native
APIs and platform differences. All 14 open-source test apps and the three
starters ran on both a Roku Ultra and a Roku Streaming Stick for 0.88.1.
The team installed the 14 apps for that release with npm's
`--legacy-peer-deps` flag. The Expo SDK 58 starter uses
React Native 0.88.1 and exercised Expo Router, as did TomoTV. In a separate host sweep of five other public
TV apps, all five installed, two built, and one started. Other device testing on
a Roku Ultra 4850X with Roku OS 16 covers focus and navigation, images, settings storage,
text, and Back and exit, including an hour-long, 14,400-input navigation soak
with flat memory, HLS and MP4 video, a React Navigation stack, and typing
through Roku's keyboard dialog. An adapter tour checks 26 library adapters on
the device, among them AsyncStorage, secure storage, safe-area insets,
FastImage, expo-image, FlashList, expo-font, a Reanimated animation and SVG and
gradient drawing. Twenty-six modules have a device record from 1.0.0-rc.5,
an earlier version of this package. Audio
playback and most of Reanimated have only host tests. Roku Express models,
hours of video playback and spoken screen-reader output are not yet tested.
[Device evidence](docs/compatibility.md#device-evidence) lists what ran and what
did not.

## Existing build pipelines

An app with its own build can keep it: `rokuPlugin` from
`react-native-roku/build/esbuild` resolves imports for Roku,
`react-native-roku/metro` supplies `withRoku` for a Metro configuration,
`createRokuSdkConfiguration` from `react-native-roku/build/project` configures
the Roku SDK build, and `createRokuHost` from `react-native-roku/sdk-host` owns
the native host. React code can extend `react-native-roku/tsconfig`. See
[existing build pipelines and Metro](docs/getting-started.md#existing-build-pipelines-and-metro).

## Fast focus moves

A card's highlight reaches the screen in the first update after a remote key
without any code from you, when its `Pressable` style function changes only
`backgroundColor`, `opacity` and a `scale` transform between focused and
resting. Development builds print a one-line hint naming the property when a
card does not qualify. The React Compiler runs on your source by default, so
components need no hand-written `memo` or `useCallback`. To move a title with
focus too, pass its text:

```tsx
<Pressable
  tvFocusPresentation={{ label: { nativeID: "selection", text: title(index) } }}
  onFocus={() => setActive(index)}
  style={({ focused }) => ({ backgroundColor: focused ? "#3456c0" : "#303040" })}
/>
```

On a Roku Ultra a 24-card shelf's moves completed in 7.1 ms for one-line
titles and 9.0 ms for wrapping titles (Solid on the same screen: 8.7 and
16.2 ms), 18 to 23 ms sooner than the same shelf without the title. [Conditions, fallbacks, how to check it
and the measurements](docs/tv-focus-performance.md).

## Develop the package itself

This section is for contributors working in the
[package repository](https://github.com/react-native-roku/react-native-roku). The
commands below exist only in that checkout; they are not in your app or in the
installed package. To build an app, use the commands in
[getting started](docs/getting-started.md).

In a clone of the repository, use Node 24.18.1 and pnpm 11.23.0:

```sh
pnpm setup:repo
pnpm check:fast
pnpm check
```

`pnpm check` runs both TypeScript boundaries, runtime/build tests, package hygiene,
and an independent consumer installed from the actual tarball. The consumer runs
outside this repository and imports only public exports.

`pnpm check` includes both packed consumers, the official SDK build and a real
headless-browser edit/error/recovery loop. The
complete example's source has no imports from a consuming application.
See [compatibility](docs/compatibility.md) and [contribution guidance](CONTRIBUTING.md)
for the bounded support contract and release gates.

See [maintenance](docs/maintenance.md) for the executable compatibility register,
CI, packed consumer updates, development cleanup, device capture and
release preparation. The package is released under the [MIT License](LICENSE).

Start with the [dev loop](https://github.com/react-native-roku/react-native-roku/blob/HEAD/docs/dev-loop.md) for the three ways to try a change (host tests, the browser preview and the device lab, all on the package's own TV reference app). See the [standalone test guide](docs/standalone-testing.md) for device setup and coverage. The [full-title Solid benchmark and measured Ultra example](https://github.com/react-native-roku/react-native-roku/blob/HEAD/benchmarks/navigation/README.md#reproduce-the-full-title-solid-scorecard) include matched inputs, per-launch tails and same-build variation.

<!-- compatibility:start -->

## What works on a Roku

Generated from [`compatibility/registry.json`](compatibility/registry.json) and the 0.88 status ledger (`compatibility/react-native/0.88/status.json`); `pnpm compat:docs` rewrites it.

- **React Native** 0.88.1, with the TV additions of react-native-tvos 0.88.1-0.
- **Verified on a Roku** means the library check ran on a Roku Ultra 4850X with Roku OS 16.1.4, from release 0.88.1 ([device record](compatibility/device-records/0.88.1.json)). The other libraries have host tests only.
- **Test apps (release 0.88.1)** 14 of 14 open-source apps passed on a Roku Ultra and a Roku Streaming Stick with Roku OS 16.

**Core React Native APIs: 102 exports**

```text
supported    █░░░░░░░░░░░░░░░░░░░    4  works, no known limits
partial      ████████████████░░░░   83  works, with limits
no-op        ███░░░░░░░░░░░░░░░░░   13  accepted and ignored
unsupported  █░░░░░░░░░░░░░░░░░░░    2  throws a clear error when used
unclassified ░░░░░░░░░░░░░░░░░░░░    0
```

**Props: 3427 of 3428 classified, 1 not yet**

```text
classified   ████████████████████ 3427  supported 2, partial 1631, no-op 1794, unsupported 0
unclassified █░░░░░░░░░░░░░░░░░░░    1  not reviewed yet; that is not the same as unsupported
```

Members (the methods and values of APIs such as `Platform` or `Animated`): 405 of 409 classified.

**Libraries: 66** (26 verified on a Roku, 40 pending). Status comes from the mix of a library's APIs: _works_ when every API is supported, _works, with limits_ when they are supported, partial or no-op, _partly unavailable_ when some APIs throw.

| Library                                                   | Version | Status             | APIs                                             | On a Roku                                                                                                                            |
| --------------------------------------------------------- | ------- | ------------------ | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| `react-native` (core)                                     | 0.88.1  | partly unavailable | 4 supported, 83 partial, 13 no-op, 2 unsupported | device journeys ran on earlier builds ([device evidence](docs/compatibility.md#device-evidence)); no module record for a release yet |
| `@d11/react-native-fast-image`                            | 8.13.0  | partly unavailable | 1 partial, 1 unsupported                         | verified, [0.88.1](compatibility/device-records/0.88.1.json)                                                                         |
| `@nozbe/watermelondb/adapters/sqlite`                     | 0.28.0  | unavailable        | 1 unsupported                                    | pending (host tests only)                                                                                                            |
| `@react-native-async-storage/async-storage`               | 2.2.0   | works, with limits | 12 partial                                       | verified, [0.88.1](compatibility/device-records/0.88.1.json)                                                                         |
| `@react-native-clipboard/clipboard`                       | 1.17.1  | works, with limits | 1 supported, 1 partial                           | pending (host tests only)                                                                                                            |
| `@react-native-community/netinfo`                         | 12.0.1  | works, with limits | 3 supported, 6 partial                           | verified, [0.88.1](compatibility/device-records/0.88.1.json)                                                                         |
| `@react-native-community/slider`                          | 5.2.2   | works, with limits | 1 partial                                        | pending (host tests only)                                                                                                            |
| `@react-native-masked-view/masked-view`                   | 0.3.2   | partly unavailable | 1 partial, 2 unsupported                         | pending (host tests only)                                                                                                            |
| `@shopify/flash-list`                                     | 2.3.2   | partly unavailable | 1 supported, 5 partial, 8 unsupported            | verified, [0.88.1](compatibility/device-records/0.88.1.json)                                                                         |
| `@shopify/react-native-skia`                              | 2.14.0  | partly unavailable | 23 supported, 26 partial, 192 unsupported        | pending (host tests only)                                                                                                            |
| `expo`                                                    | 58.1.0  | works, with limits | 28 partial                                       | verified, [0.88.1](compatibility/device-records/0.88.1.json)                                                                         |
| `expo-application`                                        | 58.1.2  | partly unavailable | 1 supported, 5 partial, 8 unsupported            | verified, [0.88.1](compatibility/device-records/0.88.1.json)                                                                         |
| `expo-asset`                                              | 57.0.10 | partly unavailable | 2 partial, 1 unsupported                         | verified, [0.88.1](compatibility/device-records/0.88.1.json)                                                                         |
| `expo-constants`                                          | 57.0.20 | partly unavailable | 3 partial, 1 unsupported                         | verified, [0.88.1](compatibility/device-records/0.88.1.json)                                                                         |
| `expo-crypto`                                             | 57.0.3  | partly unavailable | 8 partial, 5 unsupported                         | verified, [0.88.1](compatibility/device-records/0.88.1.json)                                                                         |
| `expo-device`                                             | 58.0.5  | partly unavailable | 1 supported, 16 partial, 9 unsupported           | verified, [0.88.1](compatibility/device-records/0.88.1.json)                                                                         |
| `expo-font`                                               | 57.0.1  | works, with limits | 4 supported, 5 partial                           | verified, [0.88.1](compatibility/device-records/0.88.1.json)                                                                         |
| `expo-image`                                              | 57.0.2  | partly unavailable | 3 partial, 3 unsupported                         | verified, [0.88.1](compatibility/device-records/0.88.1.json)                                                                         |
| `expo-keep-awake`                                         | 57.0.1  | works, with limits | 2 supported, 6 partial                           | verified, [0.88.1](compatibility/device-records/0.88.1.json)                                                                         |
| `expo-linear-gradient`                                    | 57.0.1  | works, with limits | 1 partial                                        | verified, [0.88.1](compatibility/device-records/0.88.1.json)                                                                         |
| `expo-linking`                                            | 57.0.5  | works, with limits | 18 partial                                       | pending (host tests only)                                                                                                            |
| `expo-localization`                                       | 58.0.5  | works, with limits | 2 supported, 4 partial                           | verified, [0.88.1](compatibility/device-records/0.88.1.json)                                                                         |
| `expo-modules-core`                                       | 58.2.0  | works, with limits | 24 partial                                       | pending (host tests only)                                                                                                            |
| `expo-router`                                             | 57.0.12 | partly unavailable | 2 supported, 30 partial, 18 unsupported          | pending (host tests only)                                                                                                            |
| `expo-router/build/global-state/getRouteInfoFromState`    | 57.0.12 | partly unavailable | 2 partial, 1 unsupported                         | pending (host tests only)                                                                                                            |
| `expo-router/build/global-state/internalNavigationEvents` | 57.0.12 | partly unavailable | 2 partial, 1 unsupported                         | pending (host tests only)                                                                                                            |
| `expo-router/head`                                        | 4.0.17  | works, with limits | 1 partial                                        | pending (host tests only)                                                                                                            |
| `expo-router/native-tabs`                                 | 58.0.34 | partly unavailable | 6 partial, 1 unsupported                         | pending (host tests only)                                                                                                            |
| `expo-router/react-navigation`                            | 57.0.12 | partly unavailable | 29 partial, 58 unsupported                       | pending (host tests only)                                                                                                            |
| `expo-router/ui`                                          | 57.0.12 | works, with limits | 3 supported, 14 partial                          | pending (host tests only)                                                                                                            |
| `expo-router/unstable-native-tabs`                        | 57.0.12 | partly unavailable | 6 partial, 1 unsupported                         | pending (host tests only)                                                                                                            |
| `expo-secure-store`                                       | 57.0.4  | partly unavailable | 10 partial, 4 unsupported                        | verified, [0.88.1](compatibility/device-records/0.88.1.json)                                                                         |
| `expo-splash-screen`                                      | 57.0.6  | works, with limits | 4 partial                                        | verified, [0.88.1](compatibility/device-records/0.88.1.json)                                                                         |
| `expo-status-bar`                                         | 57.0.1  | partly unavailable | 1 partial, 2 unsupported                         | pending (host tests only)                                                                                                            |
| `expo-video`                                              | 58.0.14 | partly unavailable | 7 partial, 2 unsupported                         | pending (host tests only)                                                                                                            |
| `expo-web-browser`                                        | 57.0.3  | partly unavailable | 4 supported, 5 partial, 1 no-op, 1 unsupported   | verified, [0.88.1](compatibility/device-records/0.88.1.json)                                                                         |
| `expo/devtools`                                           | 58.1.0  | partly unavailable | 7 partial, 1 unsupported                         | pending (host tests only)                                                                                                            |
| `expo/internal/install-global`                            | 58.1.0  | works, with limits | 1 partial                                        | pending (host tests only)                                                                                                            |
| `lottie-react-native`                                     | 7.5.1   | works, with limits | 1 partial                                        | pending (host tests only)                                                                                                            |
| `react-native-device-info`                                | 15.0.2  | partly unavailable | 28 partial, 142 unsupported                      | verified, [0.88.1](compatibility/device-records/0.88.1.json)                                                                         |
| `react-native-encrypted-storage`                          | 4.0.3   | works              | 1 supported                                      | pending (host tests only)                                                                                                            |
| `react-native-fast-image`                                 | 10.11.0 | partly unavailable | 1 partial, 1 unsupported                         | verified, [0.88.1](compatibility/device-records/0.88.1.json)                                                                         |
| `react-native-gesture-handler`                            | 3.5.0   | partly unavailable | 30 partial, 35 unsupported                       | pending (host tests only)                                                                                                            |
| `react-native-gesture-handler/ReanimatedSwipeable`        | 3.5.0   | works, with limits | 4 partial                                        | pending (host tests only)                                                                                                            |
| `react-native-gesture-handler/Swipeable`                  | 3.5.0   | works, with limits | 4 partial                                        | pending (host tests only)                                                                                                            |
| `react-native-get-random-values`                          | 2.1.0   | works, with limits | 2 partial                                        | pending (host tests only)                                                                                                            |
| `react-native-google-cast`                                | 4.9.1   | partly unavailable | 11 supported, 15 partial, 1 unsupported          | pending (host tests only)                                                                                                            |
| `react-native-keyboard-controller`                        | 1.24.0  | partly unavailable | 3 partial, 37 unsupported                        | pending (host tests only)                                                                                                            |
| `react-native-keyevent`                                   | 0.3.2   | works, with limits | 8 partial                                        | pending (host tests only)                                                                                                            |
| `react-native-linear-gradient`                            | 2.8.3   | partly unavailable | 1 partial, 1 unsupported                         | verified, [0.88.1](compatibility/device-records/0.88.1.json)                                                                         |
| `react-native-localize`                                   | 3.8.0   | partly unavailable | 14 partial, 2 unsupported                        | verified, [0.88.1](compatibility/device-records/0.88.1.json)                                                                         |
| `react-native-maps`                                       | 1.29.11 | partly unavailable | 3 supported, 1 partial, 27 unsupported           | pending (host tests only)                                                                                                            |
| `react-native-mmkv`                                       | 4.3.2   | works, with limits | 13 partial                                       | pending (host tests only)                                                                                                            |
| `react-native-nitro-modules`                              | 0.37.2  | works, with limits | 4 partial                                        | pending (host tests only)                                                                                                            |
| `react-native-pager-view`                                 | 10.0.3  | works, with limits | 2 partial                                        | pending (host tests only)                                                                                                            |
| `react-native-permissions`                                | 5.7.0   | partly unavailable | 10 supported, 4 partial, 2 unsupported           | pending (host tests only)                                                                                                            |
| `react-native-reanimated`                                 | 4.5.3   | partly unavailable | 148 partial, 43 unsupported                      | verified, [0.88.1](compatibility/device-records/0.88.1.json)                                                                         |
| `react-native-safe-area-context`                          | 5.8.1   | partly unavailable | 11 partial, 2 unsupported                        | verified, [0.88.1](compatibility/device-records/0.88.1.json)                                                                         |
| `react-native-screens`                                    | 4.30.1  | partly unavailable | 25 partial, 2 unsupported                        | pending (host tests only)                                                                                                            |
| `react-native-share`                                      | 12.3.1  | partly unavailable | 2 supported, 1 partial, 4 unsupported            | pending (host tests only)                                                                                                            |
| `react-native-sound`                                      | 0.13.0  | works, with limits | 1 partial                                        | pending (host tests only)                                                                                                            |
| `react-native-svg`                                        | 15.15.5 | partly unavailable | 28 partial, 70 unsupported                       | verified, [0.88.1](compatibility/device-records/0.88.1.json)                                                                         |
| `react-native-svg/css`                                    | 15.16.2 | partly unavailable | 6 partial, 4 unsupported                         | pending (host tests only)                                                                                                            |
| `react-native-video`                                      | 6.20.0  | partly unavailable | 7 supported, 2 partial, 10 unsupported           | pending (host tests only)                                                                                                            |
| `react-native-webview`                                    | 14.0.1  | unavailable        | 2 unsupported                                    | pending (host tests only)                                                                                                            |
| `react-native-worklets`                                   | 0.11.3  | partly unavailable | 39 partial, 9 unsupported                        | verified, [0.88.1](compatibility/device-records/0.88.1.json)                                                                         |
| `react-native-youtube-iframe`                             | 2.4.1   | partly unavailable | 3 supported, 1 unsupported                       | pending (host tests only)                                                                                                            |

Every API with its limits, what to use instead where it throws, its tests and its device evidence: the [compatibility matrix](docs/compatibility-matrix.md). To see how your own app fares, run `npx react-native-roku@rn-0.88 audit` in it (see [will my app work?](docs/getting-started.md#will-my-app-work)).
<!-- compatibility:end -->
