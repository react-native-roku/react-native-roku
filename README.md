# react-native-roku

Run your React Native app on Roku TVs and streaming players. react-native-roku
renders React Native components (React 19) to Roku's own SceneGraph nodes, lays
them out with Yoga and moves remote focus the way tvOS and Android TV do. Your
code keeps its `react-native` imports; `Platform.OS` is `"roku"`, and a file
ending in `.roku.tsx` replaces its shared version where Roku needs something
different.

It is not all of React Native: a Roku runs no Android or iOS code, so a library
with native code needs a Roku version (see [libraries](#libraries)). Version 1.0
is in release candidates, published as `react-native-roku@next`.

## Add Roku to your React Native app

You need Node 24 or later (Roku's build tools require it) and a Roku in
[developer mode](docs/getting-started.md#sideload-and-debug-on-a-roku). In the
root of a React Native or react-native-tvos app, with npm, Yarn, pnpm or Bun:

```sh
npx --yes react-native-roku@next add
npm install
npm run roku:doctor
ROKU_HOST=192.168.1.20 ROKU_DEV_PASSWORD=your-password npm run roku:run
```

`add` writes `roku.config.json` for your `AppRegistry` entry, adds the Roku
packages and the `roku:dev`, `roku:build`, `roku:run` and `roku:doctor`
scripts, and ignores the build output. It installs nothing and changes nothing
else. `roku:run` builds the channel, sideloads it and launches it;
`roku:dev` opens a browser preview that reloads as you edit.

What to expect when you port an app:

- **Focus.** Something is always focused, the remote moves between focusable
  controls such as `Pressable` and `TextInput`, and closing a screen returns
  focus to the control that opened it. An app built for tvOS or Android TV
  ports most easily.
- **Fonts.** Roku has no system fonts, so list your font files in
  `roku.config.json`.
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

## Start a new Roku app

```sh
npx --yes react-native-roku@next init my-roku-app
cd my-roku-app
pnpm install
pnpm run doctor
pnpm dev
```

The starter has a counter and a virtualized catalog you can navigate with a
remote. Edit `src/App.tsx` in the browser preview; `pnpm build` creates
`dist/roku-app.zip`, and `pnpm run device` (with `ROKU_HOST` and
`ROKU_DEV_PASSWORD` set) builds, sideloads and launches it. See the
[device setup and sideload guide](docs/getting-started.md).

## Libraries

JavaScript-only libraries work unchanged. A library with native code calls Java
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

The [compatibility matrix](docs/compatibility.md) lists supported React Native
APIs and platform differences. Device testing so far is on one device, a Roku
Ultra 4850X running Roku OS 16: focus and navigation, images, settings storage,
text, and Back and exit, including an hour-long, 14,400-input navigation soak
with flat memory, HLS and MP4 video, a React Navigation stack, and typing
through Roku's keyboard dialog. An adapter tour checks 26 library adapters on
the device, among them AsyncStorage, secure storage, safe-area insets,
FastImage, expo-image, FlashList, expo-font, a Reanimated animation and SVG and
gradient drawing; 26 modules have a device record for 1.0.0-rc.5. Audio playback, Expo Router and
most of Reanimated have only host tests. Lower-tier hardware, longer sessions
and spoken screen-reader output are not yet tested.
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

In a clone of the repository, use Node 24 (tested with 24.18.1) and pnpm 11.23.0:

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
