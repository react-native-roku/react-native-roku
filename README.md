# react-native-roku

A source-distributed React Native-compatible host for Roku SceneGraph
(RSG 2.0 / Roku SDK 2.19.1). It renders React 19.2.8 through a custom reconciler,
Yoga layout, native text metrics, and explicit platform adapters. It is not a
complete React Native implementation. The package follows semantic versioning:
a stable export does not break within a major version (see
[API stability](docs/api-stability.md)), and the adapters that have not run on a
device are listed as experimental.

## Create your first Roku app

Use Node 24.18.1 and pnpm 11.23.0. The starter includes a counter and a virtualized catalog you can navigate with a remote.

```sh
npx --yes react-native-roku@next init my-roku-app
cd my-roku-app
pnpm install
pnpm run doctor
pnpm dev
```

Edit `src/App.tsx` in the browser preview. Stop the preview and run `pnpm build` to create `dist/roku-app.zip`, or `pnpm run device` (with `ROKU_HOST` and `ROKU_DEV_PASSWORD` set) to build, sideload and launch it on a Roku in developer mode. Follow the [device setup and sideload guide](docs/getting-started.md).

## Add Roku to an existing React Native app

Run `add` in the root of a React Native or react-native-tvos app, with npm,
Yarn, pnpm or Bun:

```sh
npx --yes react-native-roku@next add
npm install
npm run roku:run   # with ROKU_HOST and ROKU_DEV_PASSWORD set
```

It writes `roku.config.json` for the app's `AppRegistry` entry (or its root
component), adds the Roku packages and `roku:dev`, `roku:build`, `roku:run` and
`roku:doctor` scripts, and ignores the build output. It installs nothing and
changes no existing value. The same source then builds for Roku: `react-native`
imports resolve to this package, `Platform.OS` is `"roku"` and `Platform.isTV`
is true, and files ending in `.roku.tsx` (then `.tv.tsx`) replace their shared
versions. See [existing apps](docs/getting-started.md#add-roku-to-an-existing-app).

Moving an existing app from 0.2 or 0.3.0-alpha.0? Read [upgrading](docs/upgrading.md) for the behaviour changes.

## What it supports

The [compatibility matrix](docs/compatibility.md) lists supported React Native APIs and platform differences. Device testing so far is on one device, a Roku Ultra 4850X running Roku OS 16: focus and navigation, images, settings storage, text, and Back and exit, including an hour-long, 14,400-input navigation soak with flat memory, HLS and MP4 video, a React Navigation stack, and typing through Roku's keyboard dialog. Audio playback, SVG, Reanimated, Expo Router, safe-area insets and secure storage have only host tests. Lower-tier hardware, longer sessions, and spoken screen-reader output are not yet tested. [Device evidence](docs/compatibility.md#device-evidence) lists what ran and what did not.

Common libraries keep their imports: the Roku build points them at adapters
built on Roku's own nodes. They include React Navigation (with
`react-native-screens` and `react-native-gesture-handler`), `react-native-video`,
`@react-native-community/netinfo`, `react-native-linear-gradient`,
`react-native-fast-image`, `@react-native-async-storage/async-storage`,
`react-native-safe-area-context`, `react-native-svg`, `react-native-reanimated`
and several Expo modules; the [registry](compatibility/registry.json) lists
each export's status. A bundled library with Android or iOS code and no adapter
gets a build warning that names it and the file that imports it. Remote focus
behaves as on tvOS and Android TV: something is always focused, and closing a
screen returns focus to the control that opened it.

The public `rokuPlugin` from `react-native-roku/build/esbuild` owns platform
resolution and pinned compatibility transforms. React code can extend
`react-native-roku/tsconfig`; SDK code uses `createRokuHost` from
`react-native-roku/sdk-host`. A normal app supplies `src/App.tsx` and `roku.config.json`. The CLI generates
SDK anchors, Scene/Main files and native helpers under `.roku/`; application
code keeps ordinary React and supported `react-native` imports. Advanced
consumers can retain their existing build pipeline through the public host and
configuration helpers.

Use `pnpm dev` for the Canvas watch/reload preview, `pnpm run doctor` for readiness,
and `pnpm build` for a finite SDK ZIP build. This development loop reloads the
page after successful compilation; it does not preserve React state through
Fast Refresh. `react-native-roku/metro` also supplies a target-scoped resolver
adapter for existing Metro configurations. The separate Metro lanes cover
packaged builds, browser reload and browser Fast Refresh. Native device
updates require another build and sideload.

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

See the [standalone test guide](docs/standalone-testing.md) for device setup and coverage. The [full-title Solid benchmark and measured Ultra example](https://github.com/react-native-roku/react-native-roku/blob/HEAD/benchmarks/navigation/README.md#reproduce-the-full-title-solid-scorecard) include matched inputs, per-launch tails and same-build variation.
