# Build a Roku app with React Native

[Quickstart with a browser preview](https://react-native-roku.dev/docs/getting-started/) · [Check an existing app](https://react-native-roku.dev/docs/compatibility/) · [See the catalog on a Streaming Stick](https://react-native-roku.dev/examples/roku-tv-app/)

Build and develop on **macOS or Linux**. Windows fails the `host OS` check
in `doctor`. Put `zip`, `unzip` and `tar` on your `PATH`. Install Chrome or
Chromium and set `ROKU_TEST_CHROMIUM` to its executable if `doctor` cannot
find it. You can preview a screen and make a ZIP without a TV.

Use Node 24.18.1 and pnpm 11.23.0. A newer Node major runs with a warning.
Existing npm, Yarn and Bun projects work too. The 0.88 cohort uses React 19.3.0,
reconciler 0.34.0, Yoga 2.0.1 (vendored asm.js build) and Roku SDK 2.19.1. The package ships
TypeScript source and public build adapters and requires only its declared dependencies.

The registry quick start uses 0.88.3. The rest of this guide describes
the 0.88.4-rc.3 preview. Use the [archive steps](#test-a-specific-archive)
for an unpublished build. The starter runs by itself.
For libraries that need [Roku adapters](library-support.md#ownership-and-migration),
use the [matching companion archive](library-support.md#try-three-libraries-in-the-starter)
for `@react-native-roku/adapters@0.88.0-rc.1` and install the original
libraries as direct dependencies. Check the [library list](library-support.md#does-not-load-yet)
before leaving 0.88.3.
Use `react-native-roku@rn-0.88` for stable React Native 0.88 projects and
`react-native-roku@rn-0.86` for React Native 0.86.

## Create and run

Choose a directory that does not exist yet. If you already have a
React Native app, see [Add Roku](#add-roku-to-an-existing-app).

For a **new 0.88.3 app**, use `curl` to update the generated pnpm settings
before installing. This keeps the renderer at 0.88.3 and updates build
dependencies including glob, minimatch and ws. If you prefer, copy the
[pinned file](https://raw.githubusercontent.com/react-native-roku/react-native-roku/66d27d644575e75d9e40aed748f336c8e4ed221f/examples/hello-roku/pnpm-workspace.yaml) into the new app as
`pnpm-workspace.yaml`. Preserve any existing workspace policy in an established
project and [review the overrides](upgrading.md) individually.

```sh
npx --yes react-native-roku@0.88.3 init my-roku-app &&
  cd my-roku-app &&
  curl -fsSL https://raw.githubusercontent.com/react-native-roku/react-native-roku/66d27d644575e75d9e40aed748f336c8e4ed221f/examples/hello-roku/pnpm-workspace.yaml -o pnpm-workspace.yaml &&
  pnpm install &&
  pnpm audit &&
  pnpm run doctor &&
  pnpm typecheck &&
  pnpm dev
```

Open the preview URL that `pnpm dev` prints once it is ready. Leave that
terminal running while you edit the app. Use the `entry` in `roku.config.json`
to find the first screen. Both the 0.88.3 and preview generators start
with `src/Catalog.tsx` by default. To start with a different screen,
pass `--template=counter`, `--template=settings` or `--template=stream`
to `init`. You can also change `entry` after installation. See
[examples](https://github.com/react-native-roku/react-native-roku/blob/HEAD/docs/examples.md)
for the file names.

Run the project's own scripts from the new directory. If the CLI warns
that the app installs its own copy, check which directory you are in.
Using a different copy of the CLI can load two runtimes and register
the component with the wrong one.

The SDK development tools can report transitive deprecation warnings during
installation. The published starter can report ESLint 9, glob and uuid.
Check the exit status, then run `pnpm run doctor`. For a dependency review,
run `pnpm why eslint glob uuid` and `pnpm audit`. Keep SDK versions coordinated.
Report install failures with the package version, operating system, Node
and package manager versions and the first error, with credentials removed.

### Test a specific archive

Use a supplied archive or build one from a clean checkout of this preview.
Run these commands in the SDK repository root on macOS or Linux.

```sh
pnpm install --frozen-lockfile
archive="$(mktemp -d)/renderer.tgz"
pnpm release:snapshot --out="$archive"
echo "$archive"
```

The preview already includes the updated pnpm settings. For a published
release you can also download its tarball in an empty directory.
For example, to get 0.88.3, run

```sh
npm pack react-native-roku@0.88.3
```

To try the current stable release on the 0.88 line instead, use
`npm pack react-native-roku@rn-0.88`. Check the version in the resulting
filename. The line tag can move, so keep the exact archive for a repeat
test or rollback.

Set `archive` to the absolute path of the tarball. Compare its SHA-256
with the release or review record before extracting it.

```sh
archive=/absolute/path/to/react-native-roku-VERSION.tgz
shasum -a 256 "$archive"
scratch=$(mktemp -d)
tar -xzf "$archive" -C "$scratch"
node "$scratch/package/bin/react-native-roku.mjs" init "$scratch/my-roku-app" --package="file:$archive"
cd "$scratch/my-roku-app"
pnpm install
pnpm run doctor
pnpm typecheck
pnpm dev
# Stop the preview before running the finite SDK build.
pnpm build
```

The generator refuses an existing destination. It does not install dependencies,
commit, publish or deploy. The CLI's `--package` option selects the renderer
dependency for `init` and `add`. The generated `src/App.tsx` shows a counter and
font samples. To try the minimal component below, replace the contents
of `src/App.tsx` and set `entry` to `"src/App.tsx"` in `roku.config.json`.

```tsx
import { View, Text } from "react-native";
export default function App() {
  return (
    <View>
      <Text>Hello Roku</Text>
    </View>
  );
}
```

`roku.config.json` owns the entry, application name, background and font assets.
This minimal example shows the entry and color defaults:

```json
{
  "name": "HelloRoku",
  "entry": "src/App.tsx",
  "colorDefaults": "light"
}
```

`"colorDefaults": "light"` draws black unset text on a light default scene.
`"colorDefaults": "dark"` draws white unset text on a dark default scene.
Explicit text and background colors take precedence.
When the device has no appearance setting, `Appearance.getColorScheme()` and
`useColorScheme()` use the configured value. If you omit `colorDefaults`, they
return `null` until the app or device supplies an appearance. The
[reading mode example](https://github.com/react-native-roku/react-native-roku/blob/66d27d644575e75d9e40aed748f336c8e4ed221f/docs/components/Appearance.md)
shows how to set a temporary override and clear it again.

The default font is Inter from the template's pinned `@expo-google-fonts/inter`
dependency. To override it, configure `fonts.defaultFamily` and a `fonts.assets`
map from physical face names to local paths or resolvable package asset paths.
The starter declares a logical `Inter` family with regular (400) and bold (700)
faces. Ordinary `Text` can use `fontWeight: "bold"` or `"700"` without selecting
an asset itself. Custom fonts declare `fonts.families`, for example
`{ "Body": { "normal": { "400": "BodyRegular", "700": "BodyBold" } } }`,
where both physical names exist in `fonts.assets`; set `defaultFamily: "Body"`.
Declare real italic files under `italic` in the same map. With the two
upright faces above, a request for `500` selects `BodyRegular` and `600`
selects `BodyBold`. An italic request also uses an upright face until
you declare an italic file. A development build reports the substitution.
The host never synthesizes bold or slanted glyphs.
Roku has no system font for apps, so the system names libraries use
(`System`, `system-ui`, `sans-serif`, and Android's `sans-serif-medium` and
other suffixed names, which also choose a weight) draw in `defaultFamily`
unless the app declares a family by that name. An unknown `fontFamily`
on ordinary `Text` falls back to the configured default with a
`C04_FONT_ASSET` development warning. A misspelled `fonts.defaultFamily`
itself can stop the build. Check it against the family and asset keys.
Generated channels declare both HD and FHD SceneGraph design resolutions. The
default React Native window is 1920 × 1080 logical points. `Dimensions` reports
that layout size, and `PixelRatio.get()` reports the UI's pixels per point
(2/3 on a 1280 × 720 UI, 1 on a 1920 × 1080 UI). Roku can render 4K video
with a separate FHD application UI. Set `"nativeUiResolution": false` in
`roku.config.json` to use the FHD-only manifest and legacy paint path.
See [Dimensions](https://github.com/react-native-roku/react-native-roku/blob/66d27d644575e75d9e40aed748f336c8e4ed221f/docs/components/Dimensions.md)
for a four-card layout and its HD and FHD measurements.

The starter configures `fonts.variants: ["tabular-nums"]`. Open the
`counter` template to see the digit sample. The build prepares a tabular
face for **each** asset. If adding one custom font causes
`C04_FONT_VARIANT_BUILD`, check that file for the supported static
single-glyph `tnum` feature. If the app has no need for tabular digits,
remove the `variants` setting and the corresponding `fontVariant` styles.
See [Text](https://github.com/react-native-roku/react-native-roku/blob/66d27d644575e75d9e40aed748f336c8e4ed221f/docs/components/Text.md)
for runtime fallbacks.

Custom pipelines can call `prepareRokuFontAssets` from the public
`build/project` export and register its returned ordinary/variant asset map and
`families` declaration. Custom SDK entry generation accepts `fontFamilies`.
Optional `viewport` defaults to 1920×1080 and `dev.port` defaults to 9389.
Optional `device.host` is the Roku's address for `react-native-roku run`
(`--device` and `ROKU_HOST` win); the developer password is never read from a file.
Optional `version` (for example `"1.2.3"`) becomes the manifest's
`major_version`, `minor_version` and `build_version`; without it the numeric
part of the app's `package.json` version is used, or `0.1.0` if there is none.
Application names must be identifiers containing letters, digits or underscores.
With the Router build plugin enabled, `routes` names the folder of an [Expo Router](#expo-router) app (`app` or
`src/app` when absent); `"entry": "expo-router/entry"` selects it explicitly.

### Check the browser preview

With the preview page active and the text keyboard closed, use the arrow
keys to move, Enter to select and Escape to go back. In the default
catalog, Right should move from `1 of 72` to `3 of 72` because card 2
is disabled. If you see a counter or episode list instead, check
`entry` in `roku.config.json`.

Start `pnpm dev` in the starter or `pnpm roku:dev` in a pnpm app set up
with `add`. Open the local URL it prints. If port 9389 is busy, stop
the other preview or try `ROKU_DEV_PORT=9390 pnpm dev` in the starter.
The environment variable takes precedence over `dev.port`. Choose an
integer from 1024 to 65535 and restart the preview to change ports.

- **No rebuild after an edit.** The CLI watches an existing `src/` tree
  and selected project files including `roku.config.json`, `package.json`
  and `babel.config.cjs`. An entry like `App.tsx` at the project root or a
  route under `app/` falls outside that tree. Restart the preview after
  changing files outside the watch list.
- **Old screen after a build error.** Open `/__roku/status` on the same
  preview URL. Check `state` and `error`. The `generation` number advances
  when a new build is published. The last good screen can remain under
  an error overlay while you fix the source.
- **Lost state after saving.** The default esbuild preview reloads the
  page on a successful build. React state and in-memory credentials reset.
  [Metro development previews](#existing-build-pipelines-and-metro)
  can keep state across safe component edits.

Check native rendering, video, focus and performance on a device.

### Build a channel ZIP

```sh
pnpm build
```

This command builds `dist/roku-app.zip` without installing it. The SDK
project in `.roku/` is generated. Edit the source and `roku.config.json`
to keep changes. Retain the font dependency's redistribution license.

**Save a copy of any ZIP you need for rollback before rebuilding.**
The packaging step removes the previous ZIP for that profile before
writing a new one. An earlier failure can leave an old ZIP in place.
Check the build exit status before installing a file from `dist/`.

Finite builds default to the `production` React profile (`__DEV__` false and
`NODE_ENV` production). The development preview defaults to `development`.
Choose explicitly with `pnpm build --profile=development` or
`pnpm dev --profile=production`. Development SDK output uses `.roku/development/`
and `dist/roku-app-development.zip`; it cannot overwrite the default candidate.
Each SDK ZIP includes `build-profile.json`. Production ZIPs leave source maps
and the SDK metafile in `.roku/dist/sdk/bundle/` for local debugging.
Development ZIPs also carry those files.
Channel identity, device qualification and publication are separate decisions.

Custom consumers use `rokuBuildProfile(name)` from
`react-native-roku/build/environment` for the same validated immutable
`defines` object. Include the profile in consumer fingerprints and transform
cache keys, and use its `development` boolean when configuring Babel callers.

### Text fidelity

By default (`"text": { "fidelity": "exact" }`), styled text keeps its existing
renderer, including bitmaps for tracking and text shadows. Set
`"text": { "fidelity": "native" }` in `roku.config.json` to draw single-style
strings and numbers with native Labels. The font's natural spacing determines
wrapping and ellipsis. A second Label draws an offset shadow in the authored
color. Blur is omitted, so a centered blur disappears. Development builds
warn once each for nonzero tracking and visible shadow blur. Nested styled
runs, unregistered font families and text decorations keep their existing
renderers.

Labels use the same resolved font weight, packaged italic face, font variant and
transformed text as layout. An italic request without a declared italic face,
or a variant without a packaged file, keeps its existing renderer. Development
builds report an unconfirmed italic face once.

When a Roku renders a particular Label face differently from the exact bitmap,
list its resolved physical name under `text.exactFaces`. For example,
`"text": { "fidelity": "native", "exactFaces": ["BodyMedium", "BodyMediumItalic"] }`
keeps tracked or shadowed text in those faces on its original renderer.
Ordinary Labels in the same faces continue through the normal Label path.

## Navigation

For two screens, keep the current selection in React state. Let Back
close the detail screen. The starter's `src/Catalog.tsx` adds a virtualized
grid, focus and scroll restoration, and a modal. Try this smaller version
in `src/App.tsx` with `entry` set to `"src/App.tsx"`.

```tsx
import { useCallback, useEffect, useState } from "react";
import { BackHandler, Pressable, Text, View } from "react-native";

const items = ["Alpine lakes", "Coastal roads", "Desert trails"];
const rowStyle = ({ focused }: { focused: boolean }) => ({
  width: 600,
  height: 80,
  marginBottom: 16,
  padding: 16,
  backgroundColor: focused ? "#3456c0" : "#303040",
});

export default function App() {
  const [selected, setSelected] = useState<string>();
  const [lastOpened, setLastOpened] = useState(items[0]);
  const close = useCallback(() => setSelected(undefined), []);
  return (
    <View style={{ width: 1920, height: 1080, padding: 100, backgroundColor: "#101014" }}>
      {selected === undefined ? (
        <List
          preferred={lastOpened}
          onOpen={(item) => {
            setLastOpened(item);
            setSelected(item);
          }}
        />
      ) : (
        <Detail item={selected} onBack={close} />
      )}
    </View>
  );
}

function List({ preferred, onOpen }: { preferred: string; onOpen: (item: string) => void }) {
  return (
    <>
      <Text style={{ fontSize: 44, color: "white", marginBottom: 32 }}>Routes</Text>
      {items.map((item) => (
        <Pressable
          key={item}
          hasTVPreferredFocus={item === preferred}
          onPress={() => onOpen(item)}
          style={rowStyle}
        >
          <Text style={{ fontSize: 32, color: "white" }}>{item}</Text>
        </Pressable>
      ))}
    </>
  );
}

function Detail({ item, onBack }: { item: string; onBack: () => void }) {
  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      onBack();
      return true;
    });
    return () => subscription.remove();
  }, [onBack]);
  return (
    <>
      <Text style={{ fontSize: 44, color: "white", marginBottom: 32 }}>{item}</Text>
      <Pressable hasTVPreferredFocus onPress={onBack} style={rowStyle}>
        <Text style={{ fontSize: 32, color: "white" }}>Back to routes</Text>
      </Pressable>
    </>
  );
}
```

Open Coastal roads and press Back once to check the returning highlight.
Press Back again on a device to check the channel exit.

- `BackHandler.addEventListener("hardwareBackPress", handler)` returns a
  subscription. Call `remove()` in the effect cleanup. Back handlers run
  in reverse registration order. Return `true` synchronously to consume
  the press or `false` to pass it on. The SDK host requests exit on an
  unhandled Back key down. See the [device observations](compatibility.md#known-platform-behaviour).
- Register the handler only while the screen that owns it is mounted, as
  `Detail` does. If the screen stays mounted underneath a modal, suspend
  its listener while the dialog is open, as `Catalog.tsx` does. Change
  `visible` in the [modal’s](https://github.com/react-native-roku/react-native-roku/blob/66d27d644575e75d9e40aed748f336c8e4ed221f/docs/components/Modal.md)
  `onRequestClose` callback.
- Give the first control of each screen `hasTVPreferredFocus`. To return focus
  to the item the user opened, remember it (`lastOpened`) and set
  `hasTVPreferredFocus` on that item when the list renders again.
- State is lost when a screen unmounts. Keep anything that must survive, such as
  a scroll offset, in a ref or state held by a parent that stays mounted, as
  `Catalog.tsx` does.

### Expo Router

For the 0.88.4 preview, install the original `expo-router` and
`@react-native-roku/adapters`.
The companion's build plugin creates the route context. The `add` command
looks for an AppRegistry entry or an App component. If an existing app
only has a routes folder, start with the Roku starter and copy your routes
and their dependencies. Keep the original Expo Router imports.

For file-based routing, trust the installed plugin explicitly in
`roku.config.json`. This opt-in lets that package run code during builds.

```json
{
  "name": "Catalog",
  "entry": "expo-router/entry",
  "buildPlugins": ["@react-native-roku/adapters"]
}
```

Extend `@react-native-roku/adapters/tsconfig.json` in the Roku TypeScript
project. This includes the renderer settings and the companion’s type
mappings. In the starter, edit `tsconfig.react.json`, the file selected
by `pnpm typecheck`. Keep other platforms’ configurations unchanged.

Expo Router entry points receive deep links while the channel is running by default.
For a React Navigation or custom entry point, set `"inputLaunch": true` in
`roku.config.json` to enable delivery to the running channel. Set it to `false`
to disable warm links. Cold launch links still work.

Keep the route files in `app` or `src/app`. Here is a small Stack that
opens a detail screen. Save the three files separately.

```tsx
// app/_layout.tsx
import { Stack } from "expo-router";
export default function RootLayout() {
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        animation: "none",
        contentStyle: { backgroundColor: "#101925" },
      }}
    />
  );
}
```

```tsx
// app/index.tsx
import { useRouter } from "expo-router";
import { Pressable, Text } from "react-native";

export default function Home() {
  const router = useRouter();
  return (
    <Pressable
      nativeID="home"
      hasTVPreferredFocus
      style={({ focused }) => ({ padding: 24, backgroundColor: focused ? "#165c99" : "#172a40" })}
      onPress={() => router.push("/detail/2")}
    >
      <Text style={{ color: "white", fontSize: 30 }}>Open item 2</Text>
    </Pressable>
  );
}
```

```tsx
// app/detail/[id].tsx
import { useLocalSearchParams, useRouter } from "expo-router";
import { Pressable, Text } from "react-native";

export default function Details() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  return (
    <Pressable
      nativeID="details"
      hasTVPreferredFocus
      style={({ focused }) => ({ padding: 24, backgroundColor: focused ? "#165c99" : "#172a40" })}
      onPress={() => router.back()}
    >
      <Text style={{ color: "white", fontSize: 30 }}>Item {id}. Back to Home</Text>
    </Pressable>
  );
}
```

With the plugin enabled, the build generates a root component. Leave
`entryMode` at its default, `"component"`. A previous `"registry"`
setting requires the entry module to register the app itself.

If the preview still opens the starter catalog, replace its `entry`
with `"expo-router/entry"`. An explicit component file takes precedence
over automatic route discovery. With no `entry` or `src/App.tsx`, the
plugin looks for `app` and then `src/app`. For a different folder set
`"routes": "src/screens"` alongside the Router entry. Combining `routes`
with a component file instead leaves no matching entry provider.

#### Check incoming links

The host passes a URL-shaped `url` or `contentId` to React Native
[Linking](https://github.com/react-native-roku/react-native-roku/blob/66d27d644575e75d9e40aed748f336c8e4ed221f/docs/components/Linking.md).
Try `contentId=shelf://detail/42` and check whether your installed router
maps it to `/detail/42`. The host also accepts an absolute path such as
`/detail/42` and passes web URLs through unchanged. Your router decides
which schemes, hosts and paths to handle. For React Navigation, configure
`linking.prefixes` and `linking.config`.

An ordinary launch has a null initial URL. A URL delivered during startup
can become the initial URL. After mounting, new links arrive as `url` events.
An opaque media ID needs an app-specific mapping.

Also try a normal launch. Press Select to open item 2. Check that the
covered button cannot take focus, then press Back and check that focus
returns to that button. The on-screen Back action needs stack history.
Opening a detail link first may leave no screen to pop. Check the
[current limits](library-support.md#what-changed-in-0884-rc2) before
adding tabs, headers or custom transitions.

Migrating a custom shell from a previous preview requires a code change.
The original Expo Router package does not provide the old `RouterStore`
or `RokuRouterProvider`. Move to Expo Router's files and hooks, or keep
your own navigation in a component entry and handle Back in the app.

### React Navigation

For React Navigation 7, install the navigators your app uses. Check that
each native dependency, including `react-native-screens`,
`react-native-gesture-handler` and `react-native-safe-area-context`, has
an implementation for Roku. The renderer does not replace these imports.

With a matching native stack and its bindings installed, try this
two-screen example. Both actions have a visible focus ring.

```tsx
import { NavigationContainer, DarkTheme } from "@react-navigation/native";
import {
  createNativeStackNavigator,
  type NativeStackScreenProps,
} from "@react-navigation/native-stack";
import { Button } from "react-native";

type Routes = { Home: undefined; Details: undefined };
const Stack = createNativeStackNavigator<Routes>();

function Home({ navigation }: NativeStackScreenProps<Routes, "Home">) {
  return <Button title="Show details" onPress={() => navigation.push("Details")} />;
}

function Details({ navigation }: NativeStackScreenProps<Routes, "Details">) {
  return <Button title="Back to home" onPress={() => navigation.goBack()} />;
}

export default function App() {
  return (
    <NavigationContainer theme={DarkTheme}>
      <Stack.Navigator screenOptions={{ headerShown: false }}>
        <Stack.Screen name="Home" component={Home} />
        <Stack.Screen name="Details" component={Details} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}
```

- Press Select on Show details. Check that focus moves to Back to home
  and that the covered control cannot take focus. Repeat with a longer
  list and check that Back returns to the opener.
- Test the remote Back key separately from the on-screen button. If it
  exits from Details, check that the installed navigator registers a Back
  handler and that the [resolver](compatibility.md#how-roku-resolves-platform-code)
  chose the intended platform files.
- For links, configure `NavigationContainer` with prefixes and screen
  paths. See [the stack example](https://github.com/react-native-roku/react-native-roku/blob/HEAD/examples/native-stack/App.tsx)
  for a parameterized item route. To make Back work when the first
  screen is an item link, the example sets `initialRouteName: "Shelf"`
  in the **linking config**. Test [a cold launch, a running channel and
  a push](https://github.com/react-native-roku/react-native-roku/blob/66d27d644575e75d9e40aed748f336c8e4ed221f/examples/native-stack/README.md)
  separately.

The [earlier navigation results](compatibility.md#react-navigation)
used bundled adapters. Review the [current binding limits](library-support.md#what-changed-in-0884-rc2)
when selecting versions.

## Fast focus moves

A card whose `Pressable` style function only changes `backgroundColor` shows its
new highlight in the first update after a remote key. Pass
`tvFocusPresentation` to move a title along with focus:

```tsx
<Pressable
  nativeID={item.id}
  tvFocusPresentation={{ label: { nativeID: "selection", text: item.title } }}
  onFocus={() => setSelected(item)}
  style={({ focused }) => ({ backgroundColor: focused ? "#3456c0" : "#303040" })}
/>
<Text nativeID="selection" style={{ width: 1050 }}>{selected.title}</Text>
```

The title is still rendered from state; the prop only lets the screen show it
earlier. [When it applies and how to check it](tv-focus-performance.md).

An always-laid-out focus ring can follow focus the same way. Name it in
`tvFocusPresentation.presence` with the opacity (or visibility) it has in each
state, and render the same values from the card's `focused` state:

```tsx
<Pressable
  nativeID={item.id}
  tvFocusPresentation={{
    presence: { nativeID: `ring-${item.id}`, opacity: { focused: 1, resting: 0 } },
  }}
>
  {({ focused }) => <View nativeID={`ring-${item.id}`} style={{ opacity: focused ? 1 : 0 }} />}
</Pressable>
```

`presence` is experimental. With `"focusEngine": true` in `roku.config.json`
(experimental) the render thread also moves focus, ring and highlight without
waiting for JavaScript; see
[render-thread focus](tv-focus-performance.md#render-thread-focus-experimental).
The generated app builds already contain the component, which the package ships in `native/components/RNRFocusRouter.xml` and `.brs` and lists in `native/manifest.json`. A custom host registers it like the other native components, passes `components.FocusRouter: "RNRFocusRouter"` and sets `focusEngine: true` in the `createRokuHost` options.

## Keep a screen mounted under another

A view with `display: "none"` behaves like a covered native screen. It stays
mounted with its state, is out of remote focus and the focus table, and costs
nothing while it is hidden: hiding it writes only its root's `visible`, its
descendants keep their native nodes, fields and text bitmaps, and nothing in it
is laid out, planned or drawn again while it is hidden and unchanged. Showing
it again unchanged writes nothing to its descendants. Changes made while it
was hidden are applied when it is shown. It gets no `onLayout` while hidden, and
reports again only a rectangle that differs from the last one it published.
Showing it again unchanged does not lay it out again either: its Yoga nodes
stay while it is hidden. Keep the screen's elements memoized so React does not
touch them when its parent hides or shows them: a screen that React updates is
planned again like any other.
When using `react-native-screens`, check the installed implementation for
inactive screen behavior.

## Scroll with focus (experimental)

A `ScrollView` or `FlatList` reveals the focused item using the measured
viewport and the item's layout. Set `horizontal` for a shelf. For regular
stops use `snapToInterval` with `snapToAlignment="center"`, or supply explicit
`snapToOffsets` for an irregular shelf. `contentInset` reserves visible space
at the edges. Grid rows and virtualized cells use the same rule.

With the render-thread focus engine the remote can reveal the item as it
moves focus. For a custom placement policy, `tvFocusScrollPlan` still
returns the content offset to scroll to when a descendant gains focus, or
`undefined` to leave it to the ordinary rule (the smallest move that shows the
descendant):

```tsx
// Keep the focused card a quarter of the way in from the start of the row.
const planRow = ({ start, viewport }: TVFocusScrollTarget) => Math.max(0, start - viewport * 0.25);

<FlatList horizontal tvFocusScrollPlan={planRow} data={items} renderItem={renderCard} />;
```

`TVFocusScrollTarget` is `{ horizontal, start, size, viewport, content, offset }`,
all in points along the scroll axis: `start` and `size` are the descendant's
layout extent measured from the top left corner of the scroll content (its focus
scale is not included), `viewport` is the visible extent, `content` the content
extent and `offset` the committed scroll offset. Nested containers each get
their own call, with the descendant's extent in that container's content. The
plan runs for the cards the engine prepares, once per distinct geometry, so keep
it cheap and pure. Without the engine, `ScrollView` also uses the plan when a
descendant gains focus, in place of the ordinary rule. An answer beyond the
scrollable range is applied as it is on the render thread and limited to the
range when JavaScript follows. See
[render-thread focus](tv-focus-performance.md#render-thread-focus-experimental).

## Start fast in a large app

A sideloaded channel cannot ship compiled bytecode, so the Roku parses all of
the app's JavaScript at launch. Then, before the first render, the default
esbuild build runs every module the entry imports. When a navigator imports
every screen, that means every module in the app. Load the screens a viewer
does not see first with `React.lazy`:

```tsx
import { lazy, Suspense, useState } from "react";
import { Text } from "react-native";
import { Home } from "./screens/Home";

const Details = lazy(() => import("./screens/Details"));

export default function App() {
  const [route, setRoute] = useState<"home" | "details">("home");
  return (
    <Suspense fallback={<Text>Loading</Text>}>
      {route === "home" ? <Home onOpen={() => setRoute("details")} /> : <Details />}
    </Suspense>
  );
}
```

The build keeps the `import()` in the channel's one script, and the screen's
modules run when it first opens. While a screen loads, Suspense hides the
previous one and remote keys do nothing until the new screen appears.

In a test app of 1,500 modules (40 screens, 2.0 MB of JavaScript) on a Roku
Ultra, loading 39 of the screens this way brought AppLaunchComplete from 4.56 s
down to 4.08 s, and module evaluation from 0.81 s down to 0.30 s. Opening each
lazy screen for the first time took about 0.2 s longer than opening it
already loaded. The
[results](https://github.com/react-native-roku/react-native-roku/blob/HEAD/benchmarks/navigation/results/2026-11-29-large-app/README.md)
break the start down.

To see where your app's start goes, build with `RNR_STARTUP_TRACE=1` and
watch the console:

```sh
RNR_STARTUP_TRACE=1 npx react-native-roku run --logs
```

Each phase prints `RNR_T <phase> <milliseconds since 1970>`. Subtract
`host-create` to read them:

| From → to                                            | What it is                                 |
| ---------------------------------------------------- | ------------------------------------------ |
| `yoga-load-start` → `yoga-load-end`                  | Loading the layout engine                  |
| `app-load-start` → `render-start`                    | Running your modules (the entry's imports) |
| `render-start` → `render-returned`                   | Rendering the first screen                 |
| `commit-preparations-ready` → `commit-layout-solved` | Laying out the first screen                |
| `committed`                                          | The first screen is on the TV              |

Before `host-create`, the Roku parses your JavaScript; that grows with its
size.

With `bundler: "metro"`, inline requires (on for Roku builds) run a module when
code first uses it. A navigator that lists every screen still uses them all at
its first render, so load screens lazily there too: with `React.lazy`, or with
React Navigation's `getComponent`.

## Sideload and debug on a Roku

The benchmarked device is a Roku Ultra 4850X running Roku OS 16.0.4 build 853
with Roku SDK 2.19.1. Use a Roku with RSG 2.0 developer support on the same
local network as your computer. [Roku developer-mode setup](https://developer.roku.com/dev/docs/developer-setup)

**Sideloading replaces the previous development channel.** Save the
ZIP you need to restore it before continuing.

1. Enable the Development Application Installer on the device and choose a
   password for the `rokudev` account. [Roku developer-mode setup](https://developer.roku.com/dev/docs/developer-setup)
2. Find the Roku's address under Settings > Network > About. Build, sideload,
   launch and confirm the app in one command. The address comes from
   `--device`, then `ROKU_HOST`, then `device.host` in
   `roku.config.json`. Use an IPv4 address or hostname without a URL
   scheme or port. Interactive discovery selects a device only if exactly
   one Roku in developer mode is found. Use `react-native-roku devices`
   to list them. Supply the address explicitly in scripts. The password
   comes only from the environment.
   Use a secret manager or a hidden prompt to keep it out of shell history.
   For example, in Bash, substitute your device address and run

   ```sh
   (
     read -rs -p 'Developer password: ' ROKU_DEV_PASSWORD || exit 1
     echo
     export ROKU_DEV_PASSWORD
     ROKU_HOST=192.0.2.10 pnpm run device
   )
   ```

   `pnpm run device` runs `react-native-roku run`. It builds the production
   ZIP and uploads it through the developer installer. An identical ZIP
   can restart the installed app. If the installer reply
   is lost, the command checks the installer page for the uploaded ZIP.

   Choose options according to what you want to test.

   - **An existing ZIP.** Use `--no-build` for `dist/roku-app.zip` or
     `--profile=development --no-build` for `dist/roku-app-development.zip`.
     The command uses the selected file without checking for newer edits.
   - **Console output.** Use `--logs` to follow port 8085 until Ctrl+C.
     Close other console sessions first. Only one connection is available.
   - **Repeated edits.** Use `--watch` to build, sideload and launch again
     after a source change. A failed build waits for the next edit.
     `--watch` cannot be combined with `--logs` or `--no-build`.

   A running result means the development channel with the expected title
   is active and its UI tree contains a recognized node, possibly just a
   `Scene`. If the channel stays in the foreground without one, the command
   fails. Use `--reboot` to restart the Roku before trying again.

   For JSON output, set `ROKU_JSON=1` and supply the device address.
   `hostReady: true` means the console reported `RNR_HOST_READY`.
   `false` means the wait timed out and `null` means the console was
   unavailable. Both can accompany a running result. An observed host
   or render error during that wait fails the command.

3. After launch, check your app's first screen and remote controls. In the
   catalog, press Right to skip the disabled second card. Open a route and
   press Back to verify that focus returns. In the counter example, Select
   should increment the count once.
4. To sideload by hand instead, open the installer's local URL and sign in as
   `rokudev`. Save the ZIP of any development channel you need to restore, then
   upload `dist/roku-app.zip` and choose ZIP for a checksum-comparable
   installation. Save the ZIP's SHA-256 and the installer checksum and byte
   count with your test notes.
5. For device debugging, run `pnpm run device --profile=development --logs`, or
   build with `pnpm build --profile=development`, sideload
   `dist/roku-app-development.zip` by hand and read the developer console at
   port 8085.
   To map a saved JavaScript stack to its source, keep the bundle from that
   exact build and run this command. [Roku SDK runtime and debugging guide](https://developer.roku.com/dev/docs/rsg-sdk-standing-docs-runtime-and-debugging-rk)

   ```sh
   pnpm exec rk decode-stack --build-dir .roku/development/dist/sdk/bundle --file roku-console.log
   ```

| Symptom                                                   | First check                                                                                                                                                                                   |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Doctor reports missing Roku SDK tooling                   | In the generated app, run `pnpm install` through your configured npm registry and rerun `pnpm run doctor`. The template declares the exact SDK cohort.                                        |
| Installer URL fails or the login is rejected              | Open the URL displayed by the device after developer-mode setup and reboot. Use the device-local `rokudev` account and the password you set for it.                                           |
| Remote automation receives 403 or cannot inspect the tree | Confirm developer mode and enable Control by mobile apps under the Roku's advanced system settings. [Roku ECP command requirements](https://developer.roku.com/dev/docs/external-control-api) |
| Font preparation reports a missing face                   | Check the physical face name and asset path in `fonts.assets`, then map the requested weight and style in `fonts.families`. Run `pnpm run doctor` and rebuild.                                |
| Bundling reports an unsupported import                    | Use a public React Native entry point and compare the imported API with the [compatibility matrix](compatibility.md). Keep SDK imports in native host code.                                   |

## Errors on the device

After an uncaught render or native commit error, the default host shows
**Render error** with the message in development. In production it shows
**Something went wrong** and adds a code if it finds one in the message.
For example, passing a nonzero numeric style ID to `StyleSheet.flatten`
during render throws `C05_STYLE`. If uncaught, this appears in production
as `Error C05_STYLE`. Pass a style object or array instead.
Press Select on **Reload** to render the app again or Back to close it.
Reload uses the same app content. A bad style will fail again until you
fix it and rebuild.

Check the device console on port 8085 for `ROKU_RENDER_ERROR` or
`ROKU_HOST_ERROR`. Run `pnpm run device --profile=development --logs`
to follow the console while you reproduce the problem. When connected
to the console, the launch check can report an error before
`RNR_HOST_READY`. A successful launch check can still be followed by
a render failure after a remote key press.

If you never see Reload, check whether startup failed before the host
had content to render. Failures in setup or content creation can escape
the error screen. Custom hosts using `mountApplication` can also set
`errorScreen: false` to let startup render errors throw.

### Reject a fallback during testing

Suppose a shelf relies on two viewability callbacks. Roku uses only the
first pair. To catch that case, add
`"strictFallbackCodes": ["C05_LIST_VIEWABILITY_PAIRS"]` to
`roku.config.json`, rebuild and open the shelf. The check runs when
`FlatList` or `SectionList` receives multiple pairs. A successful build
alone tells you nothing about which screens hit the fallback.

Omit the setting or use `[]` for normal behavior. The builder accepts
only an array of the following codes. When a selected fallback reaches
the [strict check](https://github.com/react-native-roku/react-native-roku/blob/HEAD/src/host/degrade.ts),
it throws in development and production, even on repeated calls.

- `C05_LIST_VIEWABILITY_PAIRS` checks the list case above.
- `C03_GAP` catches negative and percentage gaps that would become zero.
- `C03_NATIVE_COMPONENT` catches a missing native view when rendered
  and a dropped native command when invoked.
- `C04_RASTER_SIZE` catches text raster reduction for the 2048-pixel
  edge limit. A smaller device texture budget can trigger a separate
  `C03_TEXTURE_BOUNDS` warning instead.
- `C03_VIEW_ID` warns about duplicate IDs in development. Direct adds a suffix
  to disambiguate repeated placement IDs.
  Give each mounted view a unique `nativeID`.
- `C21_MMKV_ENCRYPTION` is still accepted. This release no longer
  bundles the MMKV adapter. Check the storage implementation you install
  before relying on any error code.

## Launch beacon

The SDK host normally signals `AppLaunchComplete` once, after the first
native commit. Decide whether that first screen is ready for the viewer.

- **Home is ready.** Let the host signal automatically.
- **A placeholder is loading.** Hold the beacon before the first commit.
  Release it when the first usable screen is ready, including a recovery
  screen if loading fails.
- **The viewer must choose a profile or sign in.** Mark the interactive
  step with [launchDialogRef](https://github.com/react-native-roku/react-native-roku/blob/66d27d644575e75d9e40aed748f336c8e4ed221f/docs/components/launchDialogRef.md).
  This lets the host report time spent in the dialog separately.

For an Expo app using a compatible `expo-splash-screen` adapter, request
the hold in the entry and release it from the ready screen.

```tsx
import * as SplashScreen from "expo-splash-screen";

SplashScreen.preventAutoHideAsync();
// ...once the home screen is ready:
SplashScreen.hideAsync();
```

The renderer's hold controls timing only. Render your own loading UI.
Library authors can call `holdLaunchComplete()` and `releaseLaunchComplete()`
from `react-native-roku/primitives`. The hold is a single flag shared
across the app. One release clears it even if two libraries requested it.
Use one owner. A hold after the signal returns `false`. If a hold remains
15 seconds after the first commit, the console warns and the host keeps
waiting. Check both the loading success and failure paths.

A custom host can instead set `"launchCompleteBeacon": false` in
`roku.config.json` and signal it itself
(`getSignalBeacon().signal("AppLaunchComplete")` from
`@roku-sdk/runtime/signal-beacon`).

For a profile picker, attach the ref to a view that unmounts when the
viewer makes a choice.

```tsx
import { View } from "react-native";
import { launchDialogRef } from "react-native-roku/app-registry";

function StartupProfilePicker() {
  return (
    <View ref={launchDialogRef()}>
      <ProfilePicker />
    </View>
  );
}
```

Mount the dialog for the time the viewer can interact with it. The SDK
host sends `AppDialogInitiate` when the dialog commits and `AppDialogComplete`
when it leaves. `AppLaunchComplete` follows the commit that shows Home, or waits
for any separate splash hold. Use one active startup dialog at a time. For a
loading screen, use the splash hold. With manual beacon mode, send the dialog
and launch beacons from your own host.

## Instant resume

By default Home closes your app and the next launch starts it again. Set
`"instantResume": true` in `roku.config.json` to have Home suspend it instead,
so a later launch resumes where the viewer left off. On Roku OS 16, Home pressed
while the app is still loading (its first few seconds) then leaves the resumed
app hung until it is closed, so test that path before turning it on.

## React Compiler

The React Compiler is on by default for the esbuild preview and device builds.
It memoizes your components and hooks at build time, so you do not need
`React.memo`, `useCallback` or `useMemo` to keep renders cheap on a Roku. It
compiles only your application's own source files (not `node_modules`), keeps
source maps, and leaves any component it cannot handle exactly as written, so
it never fails a build. Babel and the compiler ship with `react-native-roku`;
there is nothing to install. To opt out, set `"reactCompiler": false` in
`roku.config.json`.

A function the compiler compiled can still be called as a plain function, as React
Navigation does with `tabBar={RenderMenu}`: `react/compiler-runtime` resolves to a copy
that gives such a call a fresh, empty cache (one development warning, no memoizing)
instead of throwing "Invalid hook call".

On a Roku Ultra, a 24-card catalog written without any memoization finished
each focus move (new highlight and the title from React state) in 33.7 ms with
the compiler and 44.1 ms without it (means of four launches each, 33.4–34.0
against 43.0–44.9).

Metro builds do not run the compiler unless you add it. Install
`babel-plugin-react-compiler@1.0.0` in your app and add it to your own Babel
config, limited to your source:

```js
module.exports = {
  presets: ["@react-native/babel-preset"],
  overrides: [
    {
      exclude: /node_modules/,
      plugins: [["babel-plugin-react-compiler", { target: "19", panicThreshold: "none" }]],
    },
  ],
};
```

Production SDK builds can also reuse equivalent React Native `Text` elements
with scalar children and inline scalar styles. The compiler checks the imported
component and JSX shape before applying this reuse. It preserves evaluation of
the current style and child expressions and honors `"use no memo"`.

## Will my app work?

Before you port an app, ask what it uses. `audit` reads the source (it does not
run the app) and reports the React Native APIs it imports,
the members it reads (`Animated.Color`, `Platform.isTV`) and the props it sets
on their components. Check third-party support separately with the installed libraries.
Use the CLI for the version you plan to ship. These commands check 0.88.3.

```sh
npx --yes react-native-roku@0.88.3 audit                       # in the app's directory
npx --yes react-native-roku@0.88.3 audit --json                # for scripts
npx --yes react-native-roku@0.88.3 audit --strict              # exit 1 if it uses an unsupported API
npx --yes react-native-roku@0.88.3 audit --strict=unclassified # also exit 1 for what is not classified yet
```

For a workspace containing `apps/tv`, `packages/ui` and `packages/features`,
run this from the workspace root. The CLI resolves `--paths` **from the
app directory**, so go up two levels to reach the shared packages.

```sh
npx --yes react-native-roku@0.88.3 audit apps/tv --paths=../../packages/ui,../../packages/features
```

With `--json`, check `paths` and `filesScanned` before interpreting the
results. The report shows locations relative to the common ancestor of
the scanned directories. Include your shared source explicitly. A package
listed in `otherLibraries` hasn't been tested for runtime compatibility
by this command.

To audit with a specific archive, set `archive` to its absolute path and run
the CLI through npm from your app's directory. npm installs the audit tool
and its dependencies for this command.

```sh
npx --yes --package="file:$archive" -- react-native-roku audit
```

### Read the audit result

An audit can report zero unsupported exports and still fail `--strict`.
Check `privateImports` for imports under `react-native/` and inspect each
item's `members` and `props` too. The summary counts top-level items.

- **Unsupported** entries fail either strict mode. For example, replace
  `unstable_createVirtualCollectionView` with `FlatList`.
- **Unknown** entries also fail `--strict=unclassified`. Check the source
  location and try the API in a small screen.
- **No-op** entries pass both modes on their own. `ToastAndroid.show`
  displays nothing. Use `Alert` or draw a message in the screen.
- **Partial** entries also pass on their own. Review the limits on the
  members and props you use.

The scanner counts a spread such as `<View {...props} />` without
expanding it. It follows one level of local re-exports. Directory scans
skip tests, declarations and `.android`, `.ios`, `.web` and `.native`
files. A plain file can still be scanned alongside its `.roku` variant.
The full list, with limits, tests and device evidence, is the
[compatibility matrix](compatibility-matrix.md).

## Add Roku to an existing app

Use macOS or Linux. In the root of a React Native or react-native-tvos
0.88 app, run the published CLI or choose the archive command below.

```sh
npx --yes react-native-roku@0.88.3 add
```

For an unpublished candidate, use its archive for both the CLI and the
dependency that `add` writes to the app. Keep the archive available for
subsequent installs. If `react-native-roku` already appears in either
dependency section, `add` preserves that version even with `--package`.
If you already have `roku.config.json`, follow [Upgrading](upgrading.md).

```sh
archive=/absolute/path/to/react-native-roku-VERSION.tgz
npx --yes --package="file:$archive" -- react-native-roku add --package="file:$archive"
```

For **Expo Router**, 0.88.3 recognizes `"main": "expo-router/entry"`
in `package.json`. The preview's `add` looks for files and doesn't
enable a plugin from `main`. Use the [Router setup](#expo-router)
if your only entry is a routes directory. Passing `--entry=expo-router/entry`
to the preview's `add` asks it to find a file at that path.

`add` checks `index.js`, `index.tsx`, `index.ts` and `index.jsx` at the
root, then `src/index.js`, `src/index.tsx` and `src/index.ts`. Pass
`--entry=src/index.jsx` for a JSX entry under `src`. Check the entry
printed by the command before installing.

- For `AppRegistry.registerComponent` it reads a quoted key directly.
  For a variable it looks at `name` in `app.json`. It does not evaluate
  the entry. If it cannot read the key, pass `--name=HelloRoku` with
  your actual key. A name that conflicts with a detected key is rejected.
  Use `displayName` in `app.json` for a separate channel title.
- For `registerRootComponent(App)` with a resolvable relative import,
  the Roku build renders the imported component directly. Code that
  runs only in the Expo entry will be skipped. With no detected entry,
  `add` looks for an `App` file at the root or in `src`. To select a
  default export explicitly, pass its file, for example `--entry=src/App.tsx`.

Review the changes that `add` makes to the project.

- `roku.config.json` records the entry, app name, colors and starter fonts.
- `package.json` gets missing `react-native-roku`, `esbuild` and `@types/react`
  dependencies and `roku:dev`, `roku:build`, `roku:run` and `roku:doctor`
  scripts. The Roku SDK packages and the Inter font come from `react-native-roku`.
- `.gitignore` gets `.roku/` and `dist/roku-app*.zip`.
- In a standalone pnpm app, check `pnpm-workspace.yaml` for the Roku
  tooling and esbuild install scripts and `nodeLinker: hoisted`. An
  explicit linker choice is preserved. In a parent pnpm workspace
  the command prints guidance for the workspace owner.
- In some standalone npm and pnpm apps the command also adds scoped
  tooling overrides. Check the printed notes against the
  [dependency guide](upgrading.md#existing-app-dependency-checks).

It installs nothing, refuses to run twice and never replaces an existing
dependency or script. It uses the project's `packageManager` field or lockfile
to choose the next commands. Install with that same package manager, then run
the doctor and build scripts.

| Package manager | Install        | Doctor                | Build                |
| --------------- | -------------- | --------------------- | -------------------- |
| npm             | `npm install`  | `npm run roku:doctor` | `npm run roku:build` |
| Yarn            | `yarn install` | `yarn roku:doctor`    | `yarn roku:build`    |
| pnpm            | `pnpm install` | `pnpm roku:doctor`    | `pnpm roku:build`    |
| Bun             | `bun install`  | `bun run roku:doctor` | `bun run roku:build` |

With Yarn 2 or later, set `nodeLinker: node-modules` in `.yarnrc.yml` before
installing. The Roku SDK tools use files in `node_modules`, so a Yarn
Plug'n'Play install alone cannot build the channel. See [Yarn's install modes](https://yarnpkg.com/features/linkers).

`roku:build` writes `dist/roku-app.zip`. Use `roku:run` when you want to sideload
and launch the channel. The Roku build bundles with esbuild and never loads React Native itself: `react-native` imports resolve to
this package, so the installed `react-native` (or `react-native-tvos`)
dependency is left for the other platforms. Apps that rely on Babel plugins
can set `"bundler": "metro"` (see [Metro](#existing-build-pipelines-and-metro)).

The registration key must be a Roku app name: letters, digits or underscores,
starting with a letter. React Native's own templates already use such names.

### Expo apps

Install the original Expo packages you use with the companion and keep
the normal imports. Check the supported subset in each library. Apps using
`Image.loadAsync` or the Expo cache helpers should import `Image` from
`expo-image`. The renderer's `/image` entry provides React Native image
operations. Expo Router owns its route store and public entry points.
Three things change on a TV:

- **Fonts are packaged when the channel is built.** List each font file your
  `useFonts` or `loadAsync` call names under `fonts.assets` in
  `roku.config.json`, with the same name. `useFonts` then reports them loaded;
  a name that is missing fails at runtime. For build warnings about literal
  font names, include `"@react-native-roku/adapters"` in `buildPlugins`.
  List it only once if you also use Expo Router.
- **The splash adapter can hold the launch beacon.** If you call
  `SplashScreen.preventAutoHideAsync()`, release the hold with
  `SplashScreen.hideAsync()` when the screen is ready. Draw your
  own loading view (see [Launch beacon](#launch-beacon)).
- **There is no web browser.** `WebBrowser.openBrowserAsync` and
  `openAuthSessionAsync` reject; show an address or QR code for a phone, and
  sign in with a device code flow.

#### Installing with Expo's React version

Match your app's React Native minor first. An Expo SDK 58 app with React Native
0.88 and React 19.3 uses `react-native-roku@rn-0.88`. The Expo SDK 57
`with-tv` template uses React Native 0.86 and React 19.2.3, so use
`react-native-roku@rn-0.86` for that template.
On 0.86, set an explicit text `color` in that template so text is visible on
its light background.

Keep the React version used by the app. With another React 19 minor,
the Roku build uses its bundled React 19.3 and reports that selection in
`doctor`. Set `"rendererReact": true` in `roku.config.json` to select the
bundled React explicitly.

On this setup, `doctor` can flag Expo's installed Scheduler version. Run
`npm run roku:build` to verify that the Roku channel builds with its pinned
renderer dependencies.

### Libraries with Android or iOS code

To adapt a dependency, follow [Add Roku support to an existing React Native library](porting-a-library.md).

Many JavaScript-only libraries work unchanged. Try a build and verify the
app's behavior on your target device. A library with native
code is different: its JavaScript calls Java or Kotlin on Android and
Objective-C or Swift on iOS, and a Roku runs none of those, only BrightScript
and its own JavaScript engine, with no way to load third-party native code. So
choose a package with [Roku support](library-support.md). It can ship the native
factory, view, setup or JavaScript entry alongside its other platforms. A
companion can supply the same native capabilities. Projects migrating from the older bundled adapters
should follow [ownership and migration](library-support.md#ownership-and-migration).
Some capabilities cannot be adapted because Roku does
not have them: a camera, Bluetooth, biometrics, push notifications, a web view
or GPU drawing such as Skia.

For a library without an adapter, the build warns and names the file that
imports it, a missing view draws its children in a plain View and warns in
development. To reject missing views at runtime, select
[`C03_NATIVE_COMPONENT`](#reject-a-fallback-during-testing) and rebuild.
Unknown required native modules throw (see
[how Roku resolves platform code](compatibility.md#how-roku-resolves-platform-code)). Give Roku its own version in one of two
ways:

- a `.roku.tsx` (or `.roku.ts`) file next to the importing file, when only a
  few files use the library;
- a `modules` entry in `roku.config.json`, which points every import of a
  package at a file of yours in both the esbuild and Metro builds:

```json
{
  "name": "MyApp",
  "modules": { "react-native-haptic-feedback": "./src/roku/haptics.ts" }
}
```

The file exports what your code imports, built from Roku-capable pieces or as
a no-op. Each key is one import path (`"some-package"` or
`"some-package/sub"`); `react`, `react-native` and this package cannot be
replaced.

## Porting a react-native-tvos app

Start with a screen that uses the remote. Check focus, selection,
text entry and Back before adding navigation libraries. Compare
[earlier device evidence](compatibility.md#device-evidence) with the
[component reference](https://github.com/react-native-roku/react-native-roku/blob/66d27d644575e75d9e40aed748f336c8e4ed221f/docs/components/README.md)
for this candidate.

- Focus starts somewhere even if no control asks for it, as on tvOS and
  Android TV: the top-left control gets it. When the focused control is
  unmounted, hidden or disabled, focus goes back to the control that last had
  it and can take it again (the opener, after a screen closes), else the
  top-left one. `hasTVPreferredFocus` and `requestTVFocus()` still decide
  first; focus taken by Roku's keyboard dialog is left alone.
- In a grid, test the first row, a disabled item and a row beyond
  the initial viewport. Use `onFocus` and `onBlur` to track the actual
  selection target. Draw the highlight with `Pressable`’s `focused`
  style state. Check [focus guides](compatibility.md#tvfocusguideview)
  before adding individual links such as `nextFocusRight`.
- For confirmation, use [Alert](https://github.com/react-native-roku/react-native-roku/blob/66d27d644575e75d9e40aed748f336c8e4ed221f/docs/components/Alert.md)
  with up to three buttons. For a custom dialog, use `Modal`.
  `KeyboardAvoidingView` acts as a normal `View`. The keyboard opens in
  its own dialog. `StatusBar` and `LogBox` have no visible effect.

Check these differences when sharing code with other platforms.

- `Platform.OS` is `"roku"` and `Platform.isTV` is true (`isTVOS` is false).
  `Platform.select` takes the first key present in the order `roku`,
  `native`, `default`, `android`, `ios`. With just `{ ios, android }`,
  Android wins and development builds warn once. Use a
  [`.roku.tsx` file](compatibility.md#how-roku-resolves-platform-code)
  to keep a mobile dependency out of the Roku bundle.
- Use [useTVEventHandler](https://github.com/react-native-roku/react-native-roku/blob/66d27d644575e75d9e40aed748f336c8e4ed221f/docs/components/useTVEventHandler.md)
  for remote shortcuts. The ✱ key is `options` and Instant Replay is
  `instantReplay`. The first repeat also reports a long event such as
  `longSelect`. A `Pressable` has its own `delayLongPress` timer.
  For screen navigation handle `hardwareBackPress` through
  [BackHandler](https://github.com/react-native-roku/react-native-roku/blob/66d27d644575e75d9e40aed748f336c8e4ed221f/docs/components/BackHandler.md).
- Text draws only the fonts packaged through `roku.config.json`. `add`
  configures Inter with real bold and italic faces; a weight or style that is
  not declared uses the nearest declared face. Add your own font files under
  `fonts` to match your design. If using `expo-font` with the companion, list
  the same files in `fonts.assets` under the names your code uses.
- Check [Animated support](compatibility.md#motion) for timing, spring,
  decay, interpolation and composition. `useNativeDriver` is accepted
  and animations run on the JavaScript frame clock.
- `Switch` is available as a focusable 64x32 control with a focus ring; it
  has no rounded corners. `VirtualizedList` and `SectionList` work on top of
  `FlatList`; `VirtualizedList` is not lazy and section headers do not stick.
- `react-native-roku run --logs` streams the device console. An uncaught error
  shows an error screen with Reload instead of a blank channel.
- Check the [provider and version](library-support.md#ownership-and-migration)
  for Video, Gradient and Image. A library or a separate companion can supply
  the native implementation. Verify the operations you use on a device.
- For a [native library warning](compatibility.md#libraries-with-android-or-ios-code),
  check the named package and any importer shown. A package may load
  until a screen first calls its native module.
- Check for library support before using device information, localization,
  network status or `expo-video`. The renderer supplies no aliases for these.
- Apps that import named public values from `@env` can list those names in
  `roku.config.json`, for example `"dotenvImports": ["API_BASE"]`. Both Roku
  frontends export those names from the app's `.env` file or the file selected by
  `ENVFILE`. A missing value is `undefined`. Treat every listed value as public
  because the app ships it in the channel.
- Migrate public values from `react-native-config` to the named imports above
  or supply a Roku implementation of the library. Keep secrets out of the bundle.

## Register an existing React application

For an existing `src/App.tsx`, put the following in `src/index.ts`.

```tsx
import { AppRegistry } from "react-native";
import App from "./App";
AppRegistry.registerComponent("HelloRoku", () => App);
```

Keep your other `roku.config.json` settings and set these fields.

```json
{
  "name": "HelloRoku",
  "displayName": "Hello Roku",
  "entry": "src/index.ts",
  "entryMode": "registry"
}
```

The host binds its environment, loads the entry and immediately looks up
the component by `name`. Register it synchronously. In the default
`component` mode the build registers the entry's default export for you.

- **An entry calls `AppRegistry.registerConfig`.** The `add` command
  looks for `AppRegistry.registerComponent`. If you pass a file that
  only calls `registerConfig` with `--entry`, check the generated
  configuration. Set `entryMode` to `"registry"` and `name` to the
  `appKey` of a component in that config, as in the example above.
- **`R01_APP_REGISTRY` at startup.** Check spelling and case against
  `name`, even when `displayName` looks correct. If the key appears in
  `AppRegistry.getAppKeys()`, check what registered it last. A call to
  `registerRunnable` with the same key replaces a component provider.
  In a `registerConfig` entry with both `run` and `component`, `run` wins.
- **`C01_APP_REGISTRY` when mounting.** Remove the manual
  `AppRegistry.runApplication` call for a component. The host owns
  mounting and disposal. `runApplication` can invoke a function registered
  with `registerRunnable`. It cannot create a native component root.

For an archive upgrade in an existing app, save the current dependency
manifest and lockfile, then run `pnpm add "react-native-roku@file:/absolute/path/to/candidate.tgz"`.
Run doctor, typecheck, preview and a production build again. Keep the prior ZIP
and lockfile available for rollback. To roll back, restore the saved manifest
and lockfile, run `pnpm install --frozen-lockfile`, then replace the sideloaded
channel with the saved ZIP. Confirm its installer checksum and launch state.
Track remote focus with a new observation after a list or route remount before
sending an automated Select.

### Report an issue

Start with the smallest shared JSX that reproduces the behavior in a fresh
generated app. Include the dependency pins, archive SHA-256, minimal
`roku.config.json`, the production ZIP SHA-256, exact steps and expected
result. For a Roku result, include the model, firmware including build, and
whether you observed a native frame, app-tree focus or only key acknowledgement.
Attach a cropped screenshot or a short event trace when available. Remove
appliance addresses, account identifiers, credentials and private media from
reports. Keep original device logs locally.

## Audio

Import `SceneGraphAudio` and `SceneGraphAudioRef` from `react-native-roku/media`
for a nonvisual audio resource. Supply an explicit stream format (`mp3`, `mp4`,
`flac`, `hls` or `es.aac-adts`), rather than inferring it from an opaque URL.
Use its observations for state, position, duration and decoder format. Its ref
supports seek, pause, resume, stop and mute; a submitted command is not playback
evidence. Queues, admission, progress persistence and source-time mapping belong
to the application. Playback speed and fractional volume need additional output
mechanics. For a short effect, `wav` selects a packaged PCM sound without
headers. Pausing stops the effect and it has no position clock.
See the [compatibility boundary](compatibility.md#audio-resource) and
[audio example](https://github.com/react-native-roku/react-native-roku/blob/66d27d644575e75d9e40aed748f336c8e4ed221f/docs/components/SceneGraphAudio.md).

## Existing build pipelines and Metro

React code can extend `react-native-roku/tsconfig`. The public
`rokuPlugin({root})` from `react-native-roku/build/esbuild` supplies React Native resolution, library declarations, a single React resolution, `.roku` then `.tv` then shared source
selection.
Unsupported private React Native imports and SDK imports in frontend code fail
explicitly. Upstream React Native types alone do not prove implementation support.

For the built-in Metro build, set `"bundler": "metro"` in
`roku.config.json` and install the [reviewed tools](https://github.com/react-native-roku/react-native-roku/blob/HEAD/config/toolchain.json).
The CLI wraps the resolver and Babel transformer for this build. Skip
the manual wrappers below when using that path.

If you run your own Metro pipeline, wrap your existing configuration.

```js
const { withRoku } = require("react-native-roku/metro");
module.exports = withRoku(existingConfig);
```

Only the `roku` platform gets these aliases/source variants. Other targets keep
the existing resolver. CSS Interop supplies the native-style overlays used by NativeWind. Compose your Babel
transformer in a `roku-transformer.cjs` file:

```js
const { withRokuBabelTransformer } = require("react-native-roku/metro");
module.exports = withRokuBabelTransformer(require("@react-native/metro-babel-transformer"), {
  root: __dirname,
});
```

Set `transformer.babelTransformerPath` in your Metro config to
`require.resolve("./roku-transformer.cjs")`. Keep your existing Babel presets,
plugins and upstream transformer. The wrapper only prepares Roku dependency
source; it preserves the upstream arguments, results, errors and additional
exports. Other platforms pass through unchanged. Its cache key includes the
upstream key and the transformer code and data it loads (not the package's other
sources, which Metro keys by their own bytes).
A custom upstream's `getCacheKey` must cover its own configuration/dependencies.
No Metro or Babel dependency is required by the ordinary CLI/esbuild workflow.

The optional reviewed tool versions live in `config/toolchain.json` under
`optionalPackages.metro`. New projects install `react-native-tvos@0.88.1-0`
as `react-native`. An existing app can keep `react-native@0.88.1`. Both
`doctor` and Metro check the installed package name and version.

`pnpm test:metro` in a clone of the
[package repository](https://github.com/react-native-roku/react-native-roku) (not available in your app) installs
an independent archived-package consumer and checks cold production/development
Metro output and SDK integration. Set `ROKU_HERMES_EXECUTABLE` to also execute
that output in a local host Hermes CLI. Reports retain generated source, runners,
source maps, SDK programs and ZIPs under `.local/metro-consumer-*` (or
`ROKU_QUALIFY_EVIDENCE_DIR`). Host-Hermes execution links the partitioned frontend
with esbuild for the VM; SDK builds consume the separate bounded modules.

To start an independent Metro application with the 0.88.3 release, run

```sh
npx --yes react-native-roku@0.88.3 init ../my-metro-app --bundler=metro
cd ../my-metro-app
pnpm install
pnpm run doctor
pnpm typecheck
pnpm build
pnpm dev
```

To use a local archive for that Metro app, use the
[archive version of `init`](#test-a-specific-archive) with `--bundler=metro`.
The generator sets `bundler: "metro"` in `roku.config.json` and adds the optional
cohort and Babel preset. An existing app can add that field and the same tool
cohort to its dev dependencies. The CLI loads its Metro config, composes the
Roku resolver/transformer and preserves its Babel policy. Component and registry
entry modes, fonts, production/development profiles and SDK ZIP paths use the
same project builder. The SDK stage still compiles native mechanics separately.
Metro/Babel config and package manifest edits trigger full preview reloads.

Custom build systems call `buildRokuMetroModules` from `react-native-roku/build/frontend`
with `root`, `entry`, `outfile`, optional `profile` and the entry's named
`exports` (default `mountApplication`). To supply Metro settings, pass either
`configPath` or a `configuration` object. Passing both throws before bundling.
This builder applies the Roku wrappers too. It prepares full
collation data before Metro scans files, using the same bounded static data
extractor as esbuild. It then writes ESM modules with one Metro require cache,
source maps and a default 2 MiB code limit per module. An oversized module or an
unreviewed serializer shape fails explicitly. Its returned files/hashes and
`frontend.json` are build inputs for a consumer's existing artifact policy.
The returned `metafile` attributes each source factory to its actual output
chunk and records dependency edges. `assets` contains Metro's complete asset
descriptors, including density variants and configured asset-plugin metadata,
on both cold builds and transform-cache hits. Set
`imageAssets: { generatedDirectory: "/owned/output/images" }` to use the
package's raster compiler and registry. This composes configured asset plugins,
preserves their metadata, and restores physical images on cache hits using the
complete density inventory and Metro's exact source snapshots. Embedded literals
become separate static modules before a second file-map scan, preserving their
values without exceeding the module budget. Preparation stops when the graph
settles and refuses changed source snapshots; `imagePreparationPasses` records
the finite pass count. Omitting this
option retains a custom host's existing asset registry.
The frontend retains its selected `NODE_ENV` independently of the host's
environment; an explicit development profile cannot inherit production mode.
Use a generation-owned output/work directory; caller lifetime policy retires
old generations. The raw Metro bundle and map remain in the work directory.

Metro development previews preserve React state across safe component edits.
Changing a hook signature resets that component. A changed dependency graph,
configuration, runtime, asset/font or module resource lifetime requests a full
page reload. Syntax/build failures retain the last good application; corrected
component edits can resume stateful updates. Module and render failures are
reported through the preview without creating a second Metro runtime.
Production-profile previews and the default esbuild frontend retain full reload.
Finite SDK builds and device package reload do not provide native stateful hot
reload. Native behavior and performance have separate qualification gates.

### Custom browser controls and services

For a custom browser page, `react-native-roku/preview` exports
[`bindPreviewRemote`](https://github.com/react-native-roku/react-native-roku/blob/HEAD/src/testing/PreviewControls.ts).
It extends the [default preview key map](#check-the-browser-preview)
with Space for Select and Backspace for Back. Pass `textEntry` to let
an open editor keep its keys. Use `ownsKey` to leave Enter and Space to
page controls. Each optional on-screen button sends a down and an up.
Call `dispose()` to remove the listeners.

For a custom [application context](#custom-application-lifetime), supply
your own storage backend and a prefix reserved for preview data.

```ts
import { createCanvasTextEntry, createPreviewDeviceServices } from "react-native-roku/preview";

const textEntry = createCanvasTextEntry();
const services = createPreviewDeviceServices({
  storage: sessionStorage,
  prefix: "guide-preview:v1:",
  textEntry,
});
```

Pass `services` in the mount context and the same `textEntry` to
`bindPreviewRemote`. Call `textEntry.dispose()` after the app retires.
The [service adapter](https://github.com/react-native-roku/react-native-roku/blob/HEAD/src/testing/PreviewServices.ts)
stores each value under the prefix followed by `section:name`.
A custom backend needs `length` and `key(index)` for listing keys
(`C21_STORAGE_HOST`). Device facts are fixed samples unless supplied
in `facts`. The default random source is the browser.

To debug a missing highlight, run `observePreviewFocus` and pass its
`observedSequence` as the second argument to `previewSceneSnapshot`.
Compare `focus.requestSequence` and `focus.observedFixtureSequence`.
The observer checks the newest request each frame and answers only
for a matching focusable node. Call `stop()` when the page retires.
These observations and any samples from `injectPreviewVideoSample`
are browser fixtures. Verify focus and playback separately on the TV.

### Custom development servers

For a browser test, give the Node API an explicit `port: 0` to request
an available loopback port. Use `server.url` for the actual address.
The environment variable and project config still require a port
from 1024 to 65535.

```js
import { createRokuProjectDevServer } from "react-native-roku/build/project";

export async function checkPreview(root, inspectPage) {
  const server = await createRokuProjectDevServer(root, { port: 0 });
  try {
    const { state, error } = server.snapshot();
    if (state !== "ready") throw new Error(error ?? "Preview is " + state);
    await inspectPage(server.url);
  } finally {
    await server.close();
  }
}
```

Pass the app directory and an async function that finishes its browser
checks before returning. The server can start with a failed build.
On later edits, use the optional `onBuild` callback to watch for
`state === "ready"` with a higher `generation`. A failed rebuild
can leave the previous page available. Keep test output outside
`server.workspaceDirectory`. The server retires older builds as it
publishes new ones and removes its workspace on close.

Lower-level integrations use `createRokuMetroRefreshSession` and
`writeRokuRefreshBootstrap` from `/build/frontend`. Keep one session and stable
entry/generated paths across builds, pass `{session,generation}` as `refresh`
to `buildRokuMetroModules`, and put the generated bootstrap before loading the
application. Stage the returned `refreshGraph` with an identity covering all
configuration, runtime, image and font bytes. Return its plan to
`createRokuDevServer` from `/build/dev`; publish the session only when that
generation is published, discard abandoned generations and dispose on close.
Configuration changes must never be represented as safe component updates.

The package repository's `pnpm test:metro-development` (repository-only, like
the other `pnpm test:*` and `pnpm check` commands here) separately qualifies the generated
Metro app's browser development loop through the same font/edit/error/fix/session
and activation journey as the default frontend. `pnpm check` and exact-archive
candidate qualification include the Metro build/reload lanes and a separate
`pnpm test:fast-refresh` installed-consumer browser journey locally.

### Custom SDK builds

For custom hosts, `createRokuHost` from `/sdk-host` owns SDK mechanics;
`mountRegisteredApplication` from `/application` mounts a registered React app.
React-side port types come from `/host` without SDK/Solid JSX types.
`generateSdkEntry`, `createRokuSdkConfiguration`, `readRokuConfig` and
`resolveProjectFont` from `/build/project` allow an existing canonical build to
generate the same native mechanics. A custom mount pipeline can use entryMode
`mount`; the default CLI app builder requires `component` or `registry`.
`mountApplication` from `/application` takes `createWebTransport(context)` to
build the portable web runtime's transport from host ports such as
`connectSecureTextSocket`: return `{ transport, dispose }`, return `undefined` to keep
the host's own transport, and `dispose` runs after the content's disposal (and
when startup fails). The mounted application also offers `select()` and a
read-only `inputSnapshot()` for diagnostics. For a program guide with
named time zones, see [Intl setup and disposal](compatibility.md#optional-intl-bootstrap).
`prepareNativeComponents` from `/build` copies generic helpers into a generated
tree. SDK compilation remains separate from the React frontend typecheck.
`createRokuSdkConfiguration` includes `rokuSdkPipeline()`, which makes `rk build`
and `rk dev` emit the channel's JavaScript as a classic script rather than one
IIFE: Roku's JavaScript engine compiles each function on its first call and
copies every enclosing function's bindings when it does, so inside the IIFE each
first call paid for the whole program's top-level bindings (about 5 ms per
module in a large app). A `roku-config.ts` that builds its own configuration
should set `pipeline: rokuSdkPipeline(preBuild)`. The build then refuses an
entry that exports values or uses `import.meta` or top-level `await`.

After a successful SDK build and before making the channel ZIP, run
[`lowerBlockScoping`](https://github.com/react-native-roku/react-native-roku/blob/HEAD/build/blockScoping.mjs)
on the SDK project's output. This step preserves loop bindings and
variables in sibling blocks on Roku. It rewrites the directory's
`.js` files in place and updates accompanying source maps. Pass the
directory where you ran `rk build` as `sdkRoot`.

```js
import { resolve } from "node:path";
import { lowerBlockScoping } from "react-native-roku/build/project";

export function prepareChannelScripts(sdkRoot) {
  const directory = resolve(sdkRoot, "dist/sdk/bundle/source/compiled");
  const files = lowerBlockScoping(directory);
  if (!files.length) throw new Error("No compiled JavaScript in " + directory);
  return files;
}
```

An empty list can mean the path was wrong. The ordinary
`react-native-roku build` command already runs this step in both profiles.
Its SDK project root is `.roku/` for production or `.roku/development/`
for development.

Applications own routes, providers, queries, assets and product focus topology.
The host owns native lifecycle, key transport, fonts/raster setup, native service
adapters, retirement and exit requests. A stable `storageNamespace` keeps native
application storage separate. Never edit installed dependency sources.

### Load modules on first use

Deferring a dependency can shorten startup if the app first uses it
on a later screen. Check the first visit to that screen as well as launch.

- Metro defaults to inline requires when the app leaves
  `transform.inlineRequires` unset in `getTransformOptions`. The Roku
  project build warns on an explicit `false`. A supplied block list
  also survives the [Metro wrapper](https://github.com/react-native-roku/react-native-roku/blob/HEAD/build/metroFrontend.mjs).
- For esbuild, opt in with `"inlineRequires": true` in `roku.config.json`.
  The default is `false`. Eligible bound imports and assigned requires
  defer evaluation until the app reads the value. Imports from `react`
  and `react-native` are excluded. The option leaves Metro settings alone.

If an app relies on a module registering something at startup, make
that dependency explicit. With the esbuild option, a bare import such
as `import "./startup"` still runs eagerly. Reading a named import only
inside the detail screen can delay registration until a viewer opens it.
See the [import order tests](https://github.com/react-native-roku/react-native-roku/blob/HEAD/build/inlineRequires.test.mjs).

### Custom application lifetime

Custom launchers use `mountApplication` from `/application`, the same lifetime
owner used by `mountRegisteredApplication`. Content is created lazily after the
root/input and optional portable web runtime are bound:

```tsx
import { mountApplication } from "react-native-roku/application";
const app = mountApplication(context, {
  webRuntime: "host", // an explicit host fetch policy; default is portable
  setup() {
    const unsubscribe = subscribeApplicationFacts();
    return unsubscribe;
  },
  createContent() {
    const session = createApplicationSession();
    return { element: <App session={session} />, dispose: () => session.close() };
  },
});
try {
  await app.whenCommitted();
} finally {
  await app.dispose();
}
```

`context` contains `scene` and the public native-root options, plus an optional
`webTransport`. The lifetime allocates its own input; `app.input` permits host
diagnostics but must not be disposed by the consumer. `remote` and
`publishSystem` stop admitting calls as soon as disposal begins. The root
and setup subscriptions retire synchronously; disposal awaits the content
callback, then releases the web leases. Resources needed by asynchronous content
cleanup belong to that content's disposer. Repeated/reentrant calls return the same promise. Every
independent cleanup is attempted and the first cleanup error rejects that
promise. A setup/content/render error remains the original synchronous error,
with any asynchronous cleanup rejection observed internally. A throwing setup
or content factory owns its own partially constructed resources until it
returns them. Handle asynchronous commit failures and dispose in `finally`.

The root owns the supplied text/raster providers after successful allocation;
allocation failure leaves those providers with the caller. Timer compatibility
is an idempotent process bootstrap, not a per-root clock lease. Overlapping
roots require the same viewport, system and device-services ports. Web leases
can retire out of order; an older async cleanup cannot clear a newer host's
globals or resurrect a retired installation. Consumer setup still owns any
additional global policy and must honor its own overlap requirements.

[`examples/minimal/src/applicationOwnership.ts`](https://github.com/react-native-roku/react-native-roku/blob/main/examples/minimal/src/applicationOwnership.ts)
in the package repository is an executable packed-consumer example with input,
asynchronous disposal and original-error cleanup controls. Run
`pnpm test:consumer` in a clone of that repository to install and execute it
outside the checkout. It uses only public package imports and its own fixture
identities.

For NativeWind 4, install a Roku-enabled `react-native-css-interop` package.
Add its name to `buildPlugins` in `roku.config.json` to enable stylesheet
compilation. With a Tailwind config, the esbuild plugin uses NativeWind's JSX runtime for application files. It compiles
imported CSS with Tailwind directives using the installed app toolchain and
registers the resulting native styles. The Metro frontend uses the app's
existing configuration. Expo, navigation, SVG, animation and storage
integrations implement documented subsets. See the
[compatibility contract](compatibility.md).

## Static images

The default project builders package static PNG/JPEG imports and convert WebP
to PNG. SDK builds import the prepared files; the browser preview serves those
same bytes under `/assets/`. Metro selects the first density at least as large
as the target scale, or the largest available variant, while preserving logical
width/height. The current logical-pixel host targets scale 1. Custom builds may
set `imageAssets.scale` explicitly; this is build-time selection, not adaptive
device-density switching.

Set `maxImageDimension` in `roku.config.json` to a positive integer to limit the longest stored edge in pixels. Both bundlers preserve the aspect ratio and the original logical layout size. Smaller images keep their original dimensions.

Static PNG/JPEG/WebP data URI literals retain their exact authored values,
including schema-validated strings and JSX attributes. A generated registration
maps them to packaged images at the image adapter. Comments and URI-prefix
checks are untouched. Animated images and other embedded formats fail explicitly.
Host preparation and browser rendering do not establish native bitmap fidelity.

Custom build systems import `createRokuImageAssets` from
`react-native-roku/build/assets`. Its `packageImage` and `prepareEmbeddedSource`
methods compose with application-owned Babel transforms. `metroConfiguration`
provides the asset plugin/registry, `restoreMetroAssets` rematerializes a complete
Metro inventory, and `writeSdkModule` emits SDK imports for the used images.
`inventory` returns a deterministic, content-addressed file map. The optional
`esbuildPlugin` handles raster imports and embedded literals in standalone builds;
an existing Babel owner calls the preparation method before its own transform.
Use an owned output generation and retire it through your existing build policy.
`prepareEmbeddedSource` returns references to generated modules; prepare these
before starting a custom Metro file map. The public Metro frontend owns that
sequence automatically. Its optional inline mode retains literals in one module
and is suitable only when the caller separately enforces its module budget.
The compiler loads the reviewed SDK tooling's `sharp` dependency when needed.

## Qualification

`pnpm check` in a clone of the [package repository](https://github.com/react-native-roku/react-native-roku) runs both type boundaries, host/build
contracts, package hygiene, independent packed React and SDK consumers, and a
fresh-profile headless Chromium edit/reload/error/fix/activation journey. Set
`ROKU_TEST_CHROMIUM` if Chrome/Chromium is not in a standard location. Evidence
is saved under `.local/`. These checks prove the packaged development path;
firmware behavior and device performance remain unqualified.

### TypeScript for custom build tools

Use TypeScript's Bundler module resolution for `react-native-roku/build/project`.
The SDK configuration types shipped with 2.19.1 include extensionless imports
that do not resolve in strict NodeNext projects.
