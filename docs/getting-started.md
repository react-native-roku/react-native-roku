# Build a Roku app with React Native

[Quickstart with a browser preview](https://react-native-roku.dev/docs/getting-started/) · [Check an existing app](https://react-native-roku.dev/docs/compatibility/) · [See the catalog on a Streaming Stick](https://react-native-roku.dev/examples/roku-tv-app/)

Use Node 24.18.1 and pnpm 11.23.0 (a newer Node runs with a warning; npm, Yarn
and Bun projects work too). The 0.88 cohort uses React 19.3.0,
reconciler 0.34.0, Yoga 2.0.1 (vendored asm.js build) and Roku SDK 2.19.1. The package ships
TypeScript source and public build adapters and requires only its declared dependencies.

Use `react-native-roku@rn-0.88` for React Native 0.88 and
`react-native-roku@rn-0.86` for React Native 0.86.

## Create and run

Create a project directly from the registry.

```sh
npx --yes react-native-roku@rn-0.88 init my-roku-app
cd my-roku-app
pnpm install
pnpm run doctor
pnpm typecheck
pnpm dev
```

Open the preview URL that `pnpm dev` prints once it is ready. Leave that
terminal running while you edit the app. Use the `entry` in `roku.config.json`
to find the first screen. Set it to `src/Catalog.tsx` to try the grid on
0.88.1 or 0.88.2-rc.2. New 0.88.2 projects start there. See [examples](https://github.com/react-native-roku/react-native-roku/blob/main/docs/examples.md) for other entry points.

The SDK development tools can report transitive deprecation warnings during
installation. The published starter can report ESLint 9, glob and uuid.
Check the exit status, then run `pnpm run doctor`. For a dependency review,
run `pnpm why eslint glob uuid` and `pnpm audit`. Keep SDK versions coordinated.
Report install failures with the package version, operating system, Node
and package manager versions and the first error, with credentials removed.

### Test a specific archive

To verify the exact package used in a release, download the release archive into an empty
directory. Compare its SHA-256 with the release record, then use the same steps
as for an archive supplied for review.

```sh
npm pack react-native-roku@rn-0.88
```

Set `archive` to the absolute path of that file:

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
font samples. Set `entry` to that file to try this minimal component.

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
return `null` until the app or device supplies an appearance.

The default font is Inter from the template's pinned `@expo-google-fonts/inter`
dependency. To override it, configure `fonts.defaultFamily` and a `fonts.assets`
map from physical face names to local paths or resolvable package asset paths.
The starter declares a logical `Inter` family with regular (400) and bold (700)
faces. Ordinary `Text` can use `fontWeight: "bold"` or `"700"` without selecting
an asset itself. Custom fonts declare `fonts.families`, for example
`{ "Body": { "normal": { "400": "BodyRegular", "700": "BodyBold" } } }`,
where both physical names exist in `fonts.assets`; set `defaultFamily: "Body"`.
Declare real italic files under `italic` in the same map. A weight or italic the family does not declare draws with the nearest
declared face, as browsers and Android choose (for `500`, the `400` face; for
`600`, the `700` face), and a development build says once which face it used.
The host never synthesizes bold or slanted glyphs.
Roku has no system font for apps, so the system names libraries use
(`System`, `system-ui`, `sans-serif`, and Android's `sans-serif-medium` and
other suffixed names, which also choose a weight) draw in `defaultFamily`
unless the app declares a family by that name. Other unknown names fail.
Generated channels declare both HD and FHD SceneGraph design resolutions. The
default React Native window is 1920 × 1080 logical points. `Dimensions` reports
that layout size, and `PixelRatio.get()` reports the UI's pixels per point
(2/3 on a 1280 × 720 UI, 1 on a 1920 × 1080 UI). Roku can render 4K video
with a separate FHD application UI. Set `"nativeUiResolution": false` in
`roku.config.json` to use the FHD-only manifest and legacy paint path.

The starter also configures `fonts.variants: ["tabular-nums"]` and shows equal-width
digits. This prepares the font's real OpenType tabular face; it does not assume
a native font-feature field. Custom fonts must contain the admitted static
single-glyph `tnum` profile. Remove the variant example/configuration when your
app does not use it; an unconfigured or unsupported requested variant fails
explicitly. Custom pipelines can call `prepareRokuFontAssets` from the public
`build/project` export and register its returned ordinary/variant asset map and
`families` declaration. Custom SDK entry generation accepts `fontFamilies`.
Optional `viewport` defaults to 1920×1080 and `dev.port` defaults to 9389.
Optional `device.host` is the Roku's address for `react-native-roku run`
(`--device` and `ROKU_HOST` win); the developer password is never read from a file.
Optional `version` (for example `"1.2.3"`) becomes the manifest's
`major_version`, `minor_version` and `build_version`; without it the numeric
part of the app's `package.json` version is used, or `0.1.0` if there is none.
Application names must be identifiers containing letters, digits or underscores.
Optional `routes` names the folder of an [Expo Router](#expo-router) app (`app` or
`src/app` when absent); `"entry": "expo-router/entry"` selects it explicitly.

The browser Canvas host watches source and config and serializes/coalesces builds.
The default esbuild frontend reloads after a completed successful build. An error overlay retains the
last good app until the error is fixed. Configuration files remain watched after
atomic editor replacements. `ROKU_DEV_PORT` overrides the port. This is a full
page reload: React state and in-memory credentials reset. Apps may explicitly
use preview-owned `sessionStorage` for their own development credentials; the
platform does not copy credentials from another app. Native rendering, video,
focus observations and performance still need device qualification.

```sh
pnpm build
```

This finite official SDK build writes `dist/roku-app.zip` and a generated native
project in `.roku/`. Those paths are disposable. Do not edit generated Scene,
Main, anchor or native helper files. `build` writes a ZIP without installing
it. Use `react-native-roku run` or `pnpm run device` to sideload and launch
the channel. Retain the font dependency's redistribution license.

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

Most apps need nothing beyond React state: keep the current screen in state,
render one screen at a time and let Back close the screen you opened. The
starter's `src/Catalog.tsx` is a complete version of this with a virtualized
grid, focus and scroll restoration, and a modal. A minimal two-screen app:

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
      return true; // handled: do not pass Back to an older handler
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

How this works:

- `BackHandler.addEventListener("hardwareBackPress", handler)` returns a
  subscription; call `remove()` in the effect cleanup. The most recently
  registered handler runs first. Return `true` when the handler used the press;
  return `false` to let an older handler (or the host) see it. Pressing Back on
  the root screen does not close the channel on the devices measured, so the
  root screen needs no handler (see [known platform
  behaviour](compatibility.md#known-platform-behaviour)).
- Register the handler only while the screen that owns it is mounted, as
  `Detail` does. A `Modal` has its own Back handling through `onRequestClose`.
- Give the first control of each screen `hasTVPreferredFocus`. To return focus
  to the item the user opened, remember it (`lastOpened`) and set
  `hasTVPreferredFocus` on that item when the list renders again.
- State is lost when a screen unmounts. Keep anything that must survive, such as
  a scroll offset, in a ref or state held by a parent that stays mounted, as
  `Catalog.tsx` does.

### Expo Router

Expo Router entry points receive deep links while the channel is running by default.
For a React Navigation or custom entry point, set `"inputLaunch": true` in
`roku.config.json` to enable delivery to the running channel. Set it to `false`
to disable warm links. Cold launch links still work.

An Expo Router app keeps its route files. Put them in `app` (or `src/app`), with
`_layout` files that render `Stack`, `Tabs` or `Slot`, as for a phone:

```tsx
// app/_layout.tsx
import { Stack } from "expo-router";
export default function RootLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}

// app/index.tsx
import { Link, useRouter } from "expo-router";
import { Pressable, Text } from "react-native";
export default function Home() {
  const router = useRouter();
  return (
    <>
      <Pressable hasTVPreferredFocus onPress={() => router.push("/detail/2")}>
        <Text>Open item 2</Text>
      </Pressable>
      <Link href="/feed">Open the tabs</Link>
    </>
  );
}
```

There is no root component to write. With no `src/App.tsx` and no `"entry"` in
`roku.config.json`, the build treats the `app` folder as the app and generates the
root from it (set `"entry": "expo-router/entry"` to ask for this when
`src/App.tsx` exists, or `"routes": "src/screens"` for another folder).
[`examples/router-stack`](https://github.com/react-native-roku/react-native-roku/tree/HEAD/examples/router-stack)
has a stack with a parameter route and a tab group.

Roku launch parameters can carry a URL in `url` or `contentId`. For example,
`contentId=shelf://detail/42` opens the Expo route `/detail/42`. A web URL
uses its path. An absolute app path such as `/detail/42` also works. The host
passes the original string to React Native Linking and expo-linking. React
Navigation applies the app's existing `linking.prefixes` and `linking.config`.
A plain launch has a null initial URL. Subsequent URL launches reach listeners
as `url` events. An opaque media ID needs an app-specific mapping.

On a TV:

- A push covers the screen below, which stays mounted and hidden. Back on the
  remote goes back in the router, reveals that screen as it was and gives focus
  to the control that had it. Give the first control of each screen
  `hasTVPreferredFocus`; use `useFocusEffect` (with a `useCallback`) to choose
  another when a screen is revealed.
- `Tabs` draws a bar of focusable buttons (move down from a screen to reach it)
  and keeps every tab that was shown with its state. Back leaves a tab for the
  first one, then closes the app.
- No header is drawn, and there are no transitions. See
  [Expo Router in the compatibility notes](compatibility.md#expo-router) for what
  is supported and what is not.

An app that draws its own shell can still use the location history without
routes: create a `RouterStore` (from `react-native-roku/router`), mount
`RokuRouterProvider` and connect Back yourself. The hooks, `router` and
`Redirect` work on it; `Stack`, `Tabs` and `Slot` need file-based routes.

```tsx
import { useEffect } from "react";
import { BackHandler, Pressable, Text, View } from "react-native";
import { RouterStore } from "react-native-roku/router";
import { RokuRouterProvider, useLocalSearchParams, usePathname, useRouter } from "expo-router";

const store = new RouterStore("/");

export default function App() {
  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (!store.canGoBack()) return false;
      store.back();
      return true;
    });
    return () => subscription.remove();
  }, []);
  return (
    <RokuRouterProvider store={store}>
      <View style={{ width: 1920, height: 1080, padding: 100, backgroundColor: "#101014" }}>
        <Screen />
      </View>
    </RokuRouterProvider>
  );
}

function Screen() {
  const pathname = usePathname();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string }>();
  return pathname === "/detail" ? (
    <>
      <Text style={{ fontSize: 44, color: "white" }}>Item {id}</Text>
      <Pressable hasTVPreferredFocus onPress={() => router.back()} style={{ height: 80 }}>
        <Text style={{ fontSize: 32, color: "white" }}>Back</Text>
      </Pressable>
    </>
  ) : (
    <Pressable
      hasTVPreferredFocus
      onPress={() => router.push("/detail?id=2")}
      style={{ height: 80 }}
    >
      <Text style={{ fontSize: 32, color: "white" }}>Open item 2</Text>
    </Pressable>
  );
}
```

Supported on a hand-built store:

- `RouterStore` (from `react-native-roku/router`) holds the history, and
  `RokuRouterProvider` binds it to your tree.
- `useRouter()`, the module-level `router`, `usePathname()`, `useSegments()`,
  `useLocalSearchParams()`, `useGlobalSearchParams()` and `Redirect`, with
  `push`, `replace`, `navigate`, `back`, `canGoBack`, `dismiss`, `dismissTo`,
  `dismissAll` and `setParams`.
- Absolute hrefs (`"/detail?id=2"` or `{ pathname, params }`). Relative hrefs are
  not supported.

`SplashScreen` holds Roku's launch beacon (see [Launch beacon](#launch-beacon)).
On a hand-built store, `Stack`, `Tabs` and `Slot` throw `C09_ROUTER_SURFACE`
when rendered, and the store does not listen to the remote: wire Back to it as
shown. Device behavior for this adapter is still unqualified.

### React Navigation

React Navigation 7 runs on the Roku build with no changes to the navigators.
Install what your app already uses, plus the two packages React Navigation
lists as requirements (the Roku build replaces both):

```sh
npm install @react-navigation/native @react-navigation/native-stack \
  react-native-screens react-native-gesture-handler react-native-safe-area-context
```

Then use it as on any platform:

```tsx
import { NavigationContainer, DarkTheme } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";

const Stack = createNativeStackNavigator();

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

- Remote Back pops the stack: React Navigation registers a `BackHandler`
  listener, and on the first screen it lets Back through, which closes the
  channel. A listener you add yourself (a `Modal`, an open menu) runs first.
- Screens you leave stay mounted but hidden, and the remote cannot reach them.
  There are no slide transitions, swipe-back gestures or native headers; set
  `headerShown: false` and draw your own header, or use React Navigation's
  JavaScript header.
- Focus follows the screens as on tvOS and Android TV: when the focused
  control's screen is hidden, focus goes to the top-left control of the new
  screen, and when that screen closes it returns to the control that opened it.
  `hasTVPreferredFocus` or `requestTVFocus()` (for example in `useFocusEffect`)
  choose a different control, and win because they run first.

- The theme's default background is light; pass `theme={DarkTheme}` or your
  own, as above.
- A channel launch or running-channel input can supply a URL in `contentId`.
  Configure the usual `NavigationContainer linking` prefixes and screen paths.

[Compatibility](compatibility.md#react-navigation) lists what is and is not
supported. The Roku build chooses React Navigation's `.native` Back, title and
link files by itself; there is nothing to configure.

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
`react-native-screens` screens and `ScreenStack` hide their inactive screens
this way.

A render that gives an element the values it has (a new style object with the
same entries, a new inline callback) is not a change, so a parent that renders
again does not defeat any of this and nothing needs to be memoized for it. Only
what really differs is laid out, planned and written, and a commit that adds
or removes elements plans from the path to them and the siblings, not the
whole screen. Metrics or fonts that change without any render are found by
`refreshNative()`.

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

1. Enable the Development Application Installer on the device and choose a
   password for the `rokudev` account. [Roku developer-mode setup](https://developer.roku.com/dev/docs/developer-setup)
2. Find the Roku's address under Settings > Network > About. Build, sideload,
   launch and confirm the app in one command. The address comes from
   `--device`, then `ROKU_HOST`, then `device.host` in
   `roku.config.json`. Without any of them, `run` in a terminal looks for
   Rokus on the network and uses the one in developer mode;
   `react-native-roku devices` lists them, with their addresses, models and
   whether developer mode is on. The password comes only from the environment:

   ```sh
   ROKU_DEV_PASSWORD=your-password ROKU_HOST=192.168.1.125 pnpm run device
   ```

   `pnpm run device` runs `react-native-roku run`. It builds the production ZIP,
   uploads it through the developer installer (which launches the channel),
   checks the installer page for the ZIP's MD5 when the installer's reply is
   lost, and waits until the app is the active app and has drawn its first
   screen. When the device console (port 8085) is free, it also waits for the
   React host to report ready and fails with the host's error line when it
   does not start; the console accepts one connection, so close other console
   sessions first. A Roku has one sideload slot, so this replaces the channel you
   sideloaded before. Use `--profile=development` for development React,
   `--no-build` to install the ZIP already in `dist/`, `--reboot` to restart the
   device first (a Roku stops starting apps after Perfetto tracing that
   nothing reads, until it restarts) and
   `--logs` to keep printing the device console until Ctrl+C. With `--watch`,
   `run` builds, sideloads and launches again after each saved change to the
   app's files (about 15 seconds from save to screen on a Roku Ultra) until Ctrl+C, reporting a
   failed build and waiting for the next change. If the app is
   foreground but never draws, the command says so and exits non-zero without
   retrying; restart the device with `--reboot` or Settings > System > Power >
   System restart.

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

When rendering fails with an uncaught error, or a native commit fails (for
example an unsupported style), the app shows an error screen instead of a blank
one, as React Native does. A development build shows the message; a production
build shows only the error code (for example `C03_ROUNDED_SURFACE`). Select
on Reload renders the app again; Back closes it. The device console (port 8085)
and `react-native-roku run` report the full error either way. Custom hosts that
mount with `mountApplication` can pass `errorScreen: false` to keep the old
behavior, where a render error during startup throws.

## Launch beacon

Roku measures an app's launch time up to its `AppLaunchComplete` beacon. The
host signals it once your first React commit is on screen. If your first
screen is a placeholder (a splash or a loading view while data arrives), hold
it the way an Expo app holds its splash screen:

```tsx
import * as SplashScreen from "expo-splash-screen";

SplashScreen.preventAutoHideAsync();
// ...once the home screen is ready:
SplashScreen.hideAsync();
```

`expo-splash-screen` and Expo Router's `SplashScreen` hold the beacon from
`preventAutoHideAsync` until `hideAsync` or `hide`; nothing is drawn over the
app. If the beacon is still held 15 s after the first screen, the console says
so. A custom host can instead set `"launchCompleteBeacon": false` in
`roku.config.json` and signal it itself
(`getSignalBeacon().signal("AppLaunchComplete")` from
`@roku-sdk/runtime/signal-beacon`).

If viewers must choose a profile, sign in or accept an agreement before Home,
set `launchDialogRef()` as the dialog view's ref:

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
run the app) and reports every React Native and adapted-library API it imports,
the members it reads (`Animated.Color`, `Platform.isTV`) and the props it sets
on their components, with the status each has on a Roku:

```sh
npx --yes react-native-roku@rn-0.88 audit                       # in the app's directory
npx --yes react-native-roku@rn-0.88 audit apps/tv --paths=packages/ui,packages/features
npx --yes react-native-roku@rn-0.88 audit --json                # for scripts
npx --yes react-native-roku@rn-0.88 audit --strict              # exit 1 if it uses an unsupported API
npx --yes react-native-roku@rn-0.88 audit --strict=unclassified # also exit 1 for what is not classified yet
```

To audit with a specific archive, set `archive` to its absolute path and run
the CLI through npm from your app's directory. npm installs the audit tool
and its dependencies for this command.

```sh
npx --yes --package="file:$archive" -- react-native-roku audit
```

The report is grouped by status. **Unsupported** items say what to use
instead (`ToastAndroid`: use `Alert`). **Partial** items show only the limits
that apply to what the app uses. **Unknown** items are not classified yet; that
says nothing about whether they work. A prop given through a spread
(`<View {...props} />`) is counted as a spread and never guessed. A local
`index.ts` that re-exports React Native names is followed one level. Tests,
declarations and `.android`, `.ios`, `.web` and `.native` files are skipped.
The full list, with limits, tests and device evidence, is the
[compatibility matrix](compatibility-matrix.md).

## Add Roku to an existing app

In the root of a React Native or react-native-tvos app, run:

```sh
npx --yes react-native-roku@rn-0.88 add
```

`add` finds the app's `AppRegistry.registerComponent` entry (`index.js`,
`index.tsx` or `src/index.*`) and uses its registration key, or `app.json`'s
`name`, as the Roku app name; `app.json`'s `displayName` becomes the channel
title. An Expo `registerRootComponent(App)` entry, or an app with only an `App`
component, is built in component mode. Pass `--entry=<file>` or
`--name=<AppName>` to choose. It then:

- writes `roku.config.json`,
- adds `react-native-roku` and `esbuild` to `package.json`, with `roku:dev`,
  `roku:build`, `roku:run` and `roku:doctor` scripts. The Roku SDK packages and
  the Inter font come from `react-native-roku`,
- adds `.roku/` and `dist/roku-app*.zip` to `.gitignore`.
- in a pnpm project, allows the install scripts of the Roku tooling and
  esbuild in `pnpm-workspace.yaml` (pnpm 11 stops an install that runs
  unapproved scripts) and sets `nodeLinker: hoisted` unless the project
  already chose a linker. The SDK build resolves its own dependencies from the
  app root, so it needs a hoisted `node_modules`, as React Native recommends
  for pnpm; `doctor` says so when they are missing.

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

These Expo modules keep their imports and work on Roku, within the limits the
[compatibility notes](compatibility.md) list: `expo-constants`,
`expo-application`, `expo-device`, `expo-localization`, `expo-crypto`,
`expo-secure-store`, `expo-linking`, `expo-status-bar`, `expo-image`,
`expo-linear-gradient`, `expo-video`, `expo-font`, `expo-asset`,
`expo-splash-screen`, `expo-keep-awake`, `expo-web-browser` and the core of
`expo` (`registerRootComponent`, `useEvent`, `EventEmitter`). Expo Router works with
file-based routes (see [Expo Router](#expo-router)). Three things change on a TV:

- **Fonts are packaged when the channel is built.** List each font file your
  `useFonts` or `loadAsync` call names under `fonts.assets` in
  `roku.config.json`, with the same name. `useFonts` then reports them loaded;
  a name that is missing fails with the change to make, and the build warns
  about literal `useFonts`/`loadAsync` names it cannot find there.
- **The splash screen holds the launch beacon.** `SplashScreen.preventAutoHideAsync()`
  keeps Roku from recording the launch as complete until
  `SplashScreen.hideAsync()`; Roku draws its own splash, not yours (see
  [Launch beacon](#launch-beacon)).
- **There is no web browser.** `WebBrowser.openBrowserAsync` and
  `openAuthSessionAsync` reject; show an address or QR code for a phone, and
  sign in with a device code flow.

The adapter tour checks all of them but `expo-linking`, `expo-status-bar` and
`expo-video` on a Roku Ultra ([results](https://github.com/react-native-roku/react-native-roku/blob/HEAD/benchmarks/navigation/results/2026-11-29-adapter-tour/README.md)).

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

Many JavaScript-only libraries work unchanged. Try a build and verify the
app's behavior on your target device. A library with native
code is different: its JavaScript calls Java or Kotlin on Android and
Objective-C or Swift on iOS, and a Roku runs none of those, only BrightScript
and its own JavaScript engine, with no way to load third-party native code. So
such a library works on Roku only through an adapter, a Roku version of its
JavaScript API built on Roku's own nodes. This package has adapters for React
Navigation (with `react-native-screens` and `react-native-gesture-handler`),
`react-native-video`, AsyncStorage, NetInfo, `react-native-linear-gradient`,
`react-native-fast-image`, `react-native-safe-area-context`,
`react-native-svg`, Reanimated, `react-native-device-info`,
`react-native-localize`, `react-native-config`, FlashList and several Expo
modules ([registry](../compatibility/registry.json)); the build substitutes
them, so imports stay the same. Some capabilities cannot be adapted because Roku does
not have them: a camera, Bluetooth, biometrics, push notifications, a web view
or GPU drawing such as Skia.

For a library without an adapter, the build warns and names the file that
imports it, a missing view draws its children in a plain View and warns in
development. Set `"strictFallbackCodes": ["C03_NATIVE_COMPONENT"]` to reject
missing views in all builds. Unknown required native modules throw (see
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

Most TV screens run unchanged. Checked on a Roku Ultra with an unmodified
react-native-tvos screen installed with npm:

- Focus starts somewhere even if no control asks for it, as on tvOS and
  Android TV: the top-left control gets it. When the focused control is
  unmounted, hidden or disabled, focus goes back to the control that last had
  it and can take it again (the opener, after a screen closes), else the
  top-left one. `hasTVPreferredFocus` and `requestTVFocus()` still decide
  first; focus taken by Roku's keyboard dialog is left alone.
- `View`, `Text`, `Image`, `ScrollView`, `FlatList` (including
  `onEndReached`), `Pressable`, the Touchables, `Modal`, `TextInput` (focus it
  and press Select to type, through Roku's keyboard dialog),
  `StyleSheet`, `Dimensions`, `AppRegistry` and `BackHandler`.
- Remote focus: `hasTVPreferredFocus`, `nextFocusUp/Down/Left/Right`,
  `onFocus`/`onBlur`, Pressable's `focused` style state, `TVFocusGuideView`,
  and lists that scroll the focused item into view.
- `Animated` (`timing`, `spring`, `decay`, `loop`, `sequence`, `parallel`,
  `stagger`, `ValueXY`, interpolation and the `Easing` curves), `Alert`,
  `Button`, and `StatusBar`, `LogBox` and `KeyboardAvoidingView` as harmless
  no-ops.

What differs:

- `Platform.OS` is `"roku"` and `Platform.isTV` is true (`isTVOS` is false).
  `Platform.select` reads `roku`, then `native`, then `default`; an
  `{ ios, android }` object without `default` gives `undefined`. React
  Native's own types do not include `"roku"`, so for Roku-only code prefer
  files ending in `.roku.tsx` (or `.tv.tsx` for code shared with other TV
  platforms), which replace their shared versions in the Roku build.
- The remote: arrows, `select`, `playPause`, `rewind` and `fastForward` arrive
  as in react-native-tvos through `useTVEventHandler`. Back is
  `hardwareBackPress` and the event `back` (not tvOS's `menu`); the ✱ key is
  `options`. A held key also reports `longSelect`, `longUp` and so on once it
  starts repeating, as on Android TV, and Pressable's `onLongPress` fires after
  `delayLongPress`.
- Text draws only the fonts packaged through `roku.config.json`. `add`
  configures Inter with real bold and italic faces; a weight or style that is
  not declared uses the nearest declared face. Add your own font files under
  `fonts` to match your design. `expo-font`'s `useFonts` and `loadAsync` keep
  working: list the same files in `fonts.assets` under the names your code uses,
  and they report loaded; a name missing there fails with the change to make.
  An icon font is a font too: list its file under the family name the icon
  component asks for (icon libraries have not been tried on a Roku yet).
- There is no native-module bridge: libraries that need Java, Kotlin,
  Objective-C or Swift code do not run on Roku, while JavaScript-only libraries
  do (the [compatibility registry](../compatibility/registry.json) lists the
  tested ones). `useNativeDriver` is accepted, and animations run on the
  JavaScript frame clock.
- `Switch` is available as a focusable 64x32 control with a focus ring; it
  has no rounded corners. `VirtualizedList` and `SectionList` work on top of
  `FlatList`; `VirtualizedList` is not lazy and section headers do not stick.
- `react-native-roku run --logs` streams the device console. An uncaught error
  shows an error screen with Reload instead of a blank channel.
- `react-native-video` imports keep working: the Roku build plays them through
  Roku's Video node with the same props, ref methods and events (see
  [Video through react-native-video](compatibility.md#video-through-react-native-video)).
  Roku plays HLS, DASH, MP4, MKV and Smooth Streaming; give `source.type`
  when the address does not end in `.m3u8`, `.mpd`, `.mp4` and so on. You do not
  need to install the package for the Roku build.
- `react-native-linear-gradient` (including `useAngle` and `angle`) and
  `react-native-fast-image` (or `@d11/react-native-fast-image`) draw with
  Roku's own gradient and Poster, so these imports keep working too.
- When the bundle includes another library with Android or iOS code, `build`
  and `run` print a warning that names it, the file that imports it and, for
  well-known ones, what to use on Roku. If such a library ships source only
  React Native's bundler can read (Flow types), the build stops with the same
  explanation above the bundler's error.
- `react-native-device-info` reports the Roku: `getModel()` (`Ultra`),
  `getDeviceId()` (`4850X`), `getSystemName()` (`Roku OS`) and its version,
  your channel's `getVersion()` and `getBuildNumber()` from `roku.config.json`,
  and `getUniqueId()`, Roku's ID for this device and channel. What a TV does not
  have (battery, carrier, memory) answers `-1`, `false` or `"unknown"`.
- Apps that import named public values from `@env` can list those names in
  `roku.config.json`, for example `"dotenvImports": ["API_BASE"]`. Both Roku
  frontends export those names from the app's `.env` file or the file selected by
  `ENVFILE`. A missing value is `undefined`. Treat every listed value as public
  because the app ships it in the channel.
- For `import Config from "react-native-config"`, set
  `"dotenvImports": ["API_URL"]` in roku.config.json. Only listed public
  values from `.env` or `ENVFILE` ship. A populated file without an allowlist
  stops the build. Never list secrets.
- Expo apps play video with `expo-video` (`useVideoPlayer`, `VideoView` with
  `nativeControls={false}`, and `useEvent` from `expo`) through the same Video
  node.
- Expo apps get the same facts through `expo-device` (`deviceType` is
  `DeviceType.TV`), `expo-application` (the channel's title, ID and version)
  and `expo-localization` (one locale and one calendar).
- `react-native-localize` reports the Roku's locale (`en-US` from Roku's
  `en_US`), country and time zone, so `i18next` and similar setups pick the
  right language; Roku has one locale, so `getLocales()` has one entry.
- `@react-native-community/netinfo` reports the Roku's network: `wifi`,
  `ethernet` or `none`, `isConnected`, and `isInternetReachable` from Roku's own
  internet check. Addresses, network names and signal strength are `null`.

## Register an existing React application

An app can use a familiar registration entry instead of a default export:

```tsx
import { AppRegistry } from "react-native";
import App from "./App";
AppRegistry.registerComponent("HelloRoku", () => App);
```

Set `entry` to that file and `entryMode` to `registry`. Its registration key must
match `name`. The host binds its environment before loading the entry, mounts
the registered tree, and owns input/root disposal. This is a registration subset
of AppRegistry; it does not implement every upstream AppRegistry operation.

For an archive upgrade in an existing app, save the current dependency
manifest and lockfile, then run `pnpm add "react-native-roku@file:/absolute/path/to/candidate.tgz"`.
Run doctor, typecheck, preview and a production build again. Keep the prior ZIP
and lockfile available for rollback. To roll back, restore the saved manifest
and lockfile, run `pnpm install --frozen-lockfile`, then replace the sideloaded
channel with the saved ZIP. Confirm its installer checksum and launch state.
Track remote focus with a new observation after a list or route remount before
sending an automated Select.

The standalone catalogue fixture uses `react-native-safe-area-context` 5.8.1
with `SafeAreaProvider` and `useSafeAreaInsets`. See the
[compatibility registry](../compatibility/registry.json) for exact tested
combinations and outstanding execution environments.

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
mechanics. See the [compatibility boundary](compatibility.md#audio-resource).

## Existing build pipelines and Metro

React code can extend `react-native-roku/tsconfig`. The public
`rokuPlugin({root})` from `react-native-roku/build/esbuild` supplies adapter
aliases, a single React resolution, `.roku` then `.tv` then shared source
selection and pinned NativeWind corrections.
Unsupported private React Native imports and SDK imports in frontend code fail
explicitly. Upstream React Native types alone do not prove implementation support.

An existing Metro configuration can use:

```js
const { withRoku } = require("react-native-roku/metro");
module.exports = withRoku(existingConfig);
```

Only the `roku` platform gets these aliases/source variants. Other targets keep
the existing resolver. The resolver also selects the reviewed portable
NativeWind engine's native-style leaves on Roku. To prepare its component and
preference adapters for Hermes, compose your Babel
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
`optionalPackages.metro`. `pnpm test:metro` in a clone of the
[package repository](https://github.com/react-native-roku/react-native-roku) (not available in your app) installs
an independent archived-package consumer and checks cold production/development
Metro output and SDK integration. Set `ROKU_HERMES_EXECUTABLE` to also execute
that output in a local host Hermes CLI. Reports retain generated source, runners,
source maps, SDK programs and ZIPs under `.local/metro-consumer-*` (or
`ROKU_QUALIFY_EVIDENCE_DIR`). Host-Hermes execution links the partitioned frontend
with esbuild for the VM; SDK builds consume the separate bounded modules.

For an independent Metro application, initialize with:

```sh
npx --yes react-native-roku@rn-0.88 init ../my-metro-app --bundler=metro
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

Custom build systems call `buildRokuMetroModules` from `/build/frontend` with
`root`, `entry`, `outfile`, optional `profile`, `configPath` or `configuration`,
and the entry's named `exports` (default `mountApplication`). It prepares full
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

A custom browser preview page can reuse the host fixtures that the default
preview uses, from `/preview`: `bindPreviewRemote` (arrow keys, Enter, Space,
Escape and Backspace plus optional on-screen buttons, honoring open text entry),
`observePreviewFocus` (answers each focus request with the `focusedChild`
observation a device would send; a host fixture, never device evidence),
`previewSceneSnapshot` (node, listener, video and focus counts without media
addresses) and `injectPreviewVideoSample` (developer-chosen playing or paused
samples, since a browser decodes no Roku video). `createPreviewDeviceServices` supplies the
device services a preview needs: namespaced storage in `sessionStorage`, browser random
values, the preview's text entry and explicit device facts (it probes nothing).

Custom preview systems can use `createRokuProjectDevServer` from
`react-native-roku/build/project` with `root`, optional `profile`, `port` and
`onBuild`; call its asynchronous `close()` to retire watchers and its owned
workspace. Lower-level integrations use `createRokuMetroRefreshSession` and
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
read-only `inputSnapshot()` for diagnostics. `bindIntlTimeZone(system)` from
`/intl/en` configures the Intl zone from the observed device zone and follows
later changes; call the function it returns on disposal.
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
Load modules on first use. With Metro's inline requires a module runs when its
import is first used, not before the first render; Hermes on a Roku runs the
channel from source, so a large app started about 5 s sooner with them. The
`bundler: "metro"` build turns them on when the app's Metro configuration leaves
`transform.inlineRequires` unset, and warns when it sets `false` (as Expo's
default does). A pipeline that runs Metro itself should set
`transform.inlineRequires: true` in `getTransformOptions` for the Roku build.

For the esbuild frontend, opt in with `"inlineRequires": true` in
`roku.config.json`. The default is `false`. Bound imports and eligible assigned
requires load the dependency when the build reads the imported value. Bare
imports such as `import "./startup"` and static re-exports still evaluate eagerly.
Top-level effects in bound dependencies can run later. Metro continues to use
its own transform settings.

After the SDK build, call `lowerBlockScoping` from `/build/project` on
`dist/sdk/bundle/source/compiled` (as `react-native-roku build` does): Roku's
JavaScript engine gives `let` and `const` function scope, so closures made in a
loop share one variable and minified code that reuses names in sibling blocks
breaks on the device unless they are lowered to `var` first.

Applications own routes, providers, queries, assets and product focus topology.
The host owns native lifecycle, key transport, fonts/raster setup, native service
adapters, retirement and exit requests. A stable `storageNamespace` keeps native
application storage separate. Never edit installed dependency sources.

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

For an app with NativeWind 4 and a Tailwind config, the default esbuild
frontend uses NativeWind's JSX runtime for application files. It compiles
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
