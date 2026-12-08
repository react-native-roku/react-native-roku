# North-star apps: where an unmodified TV app stops

The goal: an unmodified open-source React Native or Expo TV app builds with
react-native-roku, runs on a Roku and passes focus-checked journeys, so the
Roku-only code in a product built on it trends to zero. This report is the first
measurement. Nothing here was changed in the apps: the only file added to each is
`roku.config.json` (kept in this folder). Reproduce with `pnpm north-star all`
(see `scripts/north-star.mjs`); the apps, commits and licenses are in `apps.json`.

Measured on 2026-11-30 against `1d40a72` (integration/0.86.0-rc.1) plus this
branch's one-line `nodePaths` fix, on a Roku Ultra (firmware 16.0.4). Device runs
went through the lab (`pnpm lab:device`, focus-checked key presses only).

## Host results on 2026-12-01

The host mounted the production frontend from each pinned upstream app with
external network access disabled. It dispatched remote key-down and key-up and
checked the resulting focus before advancing. Font metrics are approximate. All nine pinned applications built SDK ZIPs and
rendered on the host. Eight passed a journey with empty storage. Open Tarteel
passed with its catalog cache seeded. All nine source trees retained their
original tracked files.

On the same three pinned apps, `4c771f0` passed a host journey for one app,
TomoTV. Amazon Multi-TV rendered, but its first focus was `:rp1:` instead of Home. Hoppix threw
while accessing `window`. All three now pass an observed host focus journey.
The earlier SDK check stopped on `RoundedBorder` for all three, so the baseline
host replay used the production frontends emitted before that package step.

| App              | SDK ZIP runtime | Fresh host               | Focus-checked host result                                                                                                                        |
| ---------------- | --------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| TomoTV           | `a1d1bc9`       | 50 nodes                 | Empty account picker. Demo → Add Account → server form → Back → Add Account → Demo passed. The authenticated Home start was unavailable.         |
| Amazon Multi-TV  | `a1d1bc9`       | 72 nodes                 | Down moved from Home to Explore in the initial drawer. Up returned to Home.                                                                      |
| Hoppix TV        | `1799b28`       | 1,055 nodes              | Right changed the active spatial card and Left restored the original identity.                                                                   |
| Marquee          | `a1d1bc9`       | 198 nodes                | Opening Harbor Lights reached its detail action. Back restored the original poster.                                                              |
| WeatherTV        | `a1d1bc9`       | 221 nodes                | Opening Big Buck Bunny reached its named Play action. Back restored its movie card.                                                              |
| tvOS Search Demo | `a1d1bc9`       | 152 nodes                | Down moved from Poster to Portrait. Up returned to Poster.                                                                                       |
| Tic Tac Toe      | `298acfb`       | 27 nodes                 | Right moved from You to AI. Left returned to You.                                                                                                |
| Open Tarteel TV  | `bdddaac`       | 46 nodes                 | Fresh offline startup waited for the remote catalog. With two cached reciters, Right moved from Sample A to Sample B. Left returned to Sample A. |
| FreePlay         | `3782fbd`       | 12 nodes at first render | Right moved from SignPresenter to Lessons.church. Left opened the sidebar and focused Settings.                                                  |

FreePlay’s production ZIP `8820e120046c` built from its original
MIT-licensed source, with only the Roku configuration added. The configured
`dotenvImports` list declares the public `API_BASE` name used by the app’s
Babel configuration. The host loaded its bundled catalog from empty storage.
The first proposed journey expected Left to return to the first provider.
The upstream navigation wrapper opens the sidebar on Left. The verified journey
requires the exact identities of both provider cards and the Settings control.
The host reported one animation fallback warning and no unhandled rejections.

TomoTV also mounted 152 nodes with two cached library cards in a synthetic
account. All five catalog-folder checks passed, including opening one folder
and returning to the same card. The historical authenticated Home journey
starts in a different account state. It remains pending for the device.

Open Tarteel rendered 177 nodes with the named `cached-catalog` fixture. Its
app requests native TV focus on the first reciter. The active native identity and
accessible name agreed on both arrows. Fresh offline startup produced 46 nodes
and no catalog card. The physical queue requires a populated catalog with two
adjacent reciter cards.

Tic Tac Toe’s upstream app pins React 18.3.1. Its first SDK ZIP contained both
original WAV files, but React crashed before the first commit. The app’s
`rendererReact` opt-in uses the renderer’s compatible React across the Roku
bundle. The packaged WAVs matched the upstream 470,730-byte and 22,778-byte
sources byte for byte. The menu journey exercised directional focus.

Amazon Multi-TV and Hoppix use the application-scoped platform file order. Hoppix
observes the active spatial root through the `spatial-navigation` lab option.
Its repeated card labels need a generated unique identity. The app also emitted
one warning about using the JavaScript animation driver.

To repeat a host journey after the production build, run `pnpm north-star journey
--app=marquee`. TomoTV’s offline first launch uses `--app=tomotv
--journey=welcome-add-account`. Each host fixture is explicitly named on the
command line and seeds only the recording host’s in-memory storage.

## Result at a glance

| App                                                                                           | License | Stack                                      | Build at base                                               | With known-gap probes                       | On a Roku                                                                                       |
| --------------------------------------------------------------------------------------------- | ------- | ------------------------------------------ | ----------------------------------------------------------- | ------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| [tomotv](https://github.com/keiver/tomotv) `7a0af7b`                                          | MIT     | Expo Router, react-native-tvos, Reanimated | fails (JSX, .ttf, 4 Expo Router subpaths, 1 private import) | fails: Expo Router subpaths, private import | not run (no ZIP)                                                                                |
| [multi-tv](https://github.com/AmazonAppDev/react-native-multi-tv-app-sample) `fdc5a7d`        | MIT-0   | Expo 54, React Navigation 7 drawer + stack | fails (workspace imports, then .ttf)                        | builds, crashes at first render             | error screen: `ie?.addEventListener is not a function` (web Drawer chosen)                      |
| [hoppix-tv](https://github.com/bamlab/react-tv-space-navigation) `7e31e42` (packages/example) | MIT     | Expo 53, React Navigation 6 tabs + stack   | fails (.ttf only)                                           | builds, crashes (see below)                 | startup error `window` (web remote control); after fixes `React error #321` on first focus move |

No journey with exact control names could be written: no app got past its first
screen, so every device run ended on Roku's error screen (`roku-error-reload`). The
lab did what it should: it refused to press anything on a screen that was not the
expected one. `journeys.json` for each app holds one `explore` journey (arrow keys
only, never Select or Back) whose expectation rejects the error screen; it
becomes a real journey once an app renders.

"Probes" are workarounds applied to the overlay's copy of the build, never to the
app or to this checkout: `pnpm north-star overlay --app=ID --probe=NAME`. A
result that needed one is labelled. The historical probes were `ttf-empty`, `js-jsx`, `native-first`,
`android-first-app` and `require-condition`. Current runs select the file order in
`roku.config.json` with `platformFileOrder`.

## Gaps, by owning area

A = build pipeline, B = Expo modules, native-module shims, private
`react-native/Libraries` imports, C = Reanimated, no-equivalent stubs, public
react-native exports. "Fixed here" means fixed on this branch.

### A. Build pipeline

1. **No `.ttf` loader.** `require("./assets/fonts/X.ttf")` (multi-tv, hoppix-tv)
   and every `@expo/vector-icons` font (tomotv) fail with "No loader is configured
   for .ttf files". `fonts.assets` in `roku.config.json` does not help, because the
   `require` still needs a loader. Blocks all three apps. (Agent A reports a fix.)
2. **JSX in `.js` files of dependencies.** `@expo/vector-icons` (`createIconSet.js`,
   `create-icon-set.js`, `icon-button.js`) ships JSX; esbuild reports "JSX syntax
   extension is not currently enabled". Blocks tomotv. (Agent A reports a fix.)
3. **`.native` loses to the plain file.** `react-native-drawer-layout` ships
   `Drawer.js` (the web one, which uses `element.addEventListener` on a ref) and
   `Drawer.native.js`; Roku picks `Drawer.js`, and multi-tv shows the error screen
   at first render. Metro prefers `.native` on native platforms and `docs/compatibility.md`
   documents the opposite order. (Agent A reports a fix.) With the order flipped
   for that package, the build stops on item C1.
4. **`.android` loses to the plain (web) file in app code.** hoppix-tv has
   `RemoteControlManager.ts` (web: `window.addEventListener`) beside `.android.ts` and
   `.ios.ts`; Roku picks the web file and the channel dies at startup with
   `Property 'window' doesn't exist`. Roku is documented as "Android-flavoured TV",
   but only when no plain file exists. Not covered by the `.native` fix above; needs a
   decision on whether `.android` outranks the plain file when a `.web` variant is
   absent. Probe `android-first-app` shows what follows.
5. **`require()` resolves through the `import` condition.** `conditions` was
   `["roku","import","default"]`, so a CommonJS caller gets the ES module of a package
   with `import` and `default` conditions: `@emotion/react` calling
   `require("@babel/runtime/helpers/extends")` gets a namespace object and crashes with
   "n is not a function (it is Object)" on hoppix-tv. (Agent A reports a fix.)
6. **Monorepo workspace packages cannot find the app's dependencies. Fixed here.**
   `packages/shared-ui` (multi-tv) declares only peer dependencies and imports
   `react-tv-space-navigation`, `@react-navigation/*` and an undeclared `mitt`; Metro finds
   them through `resolver.nodeModulesPaths`. The esbuild build now falls back to the app's
   `node_modules` (`nodePaths` in `build/project.mjs`).
7. **The SDK stage needs the Roku toolchain at the app root.** The build runs
   `node_modules/@roku-sdk/tooling/bin/rk.mjs` and extends `@roku-sdk/rsg-ts/tsconfig.json`
   from the app root, so an app that does not list `@roku-sdk/*` cannot build even when
   `react-native-roku` is installed. `add` writes them into `package.json`; the overlay
   links them instead so the app's manifest stays untouched. Resolving them from the
   package's own dependencies would make "add Roku to an unmodified app" possible
   without editing `package.json`.
8. **Expo Router scans test files as routes.** `app/__tests__/player.menuPop.test.tsx`
   (tomotv) is imported as a route and fails on its own imports. Files under
   `__tests__` (and `*.test.*`) should not be routes.

### B. Expo modules, native-module shims, private imports

1. **Expo Router subpaths.** The adapter covers only `expo-router` itself.
   tomotv imports `expo-router/react-navigation` (28 files) and
   `expo-router/unstable-native-tabs` (`app/(tabs)/_layout.tsx`); the build stops with
   "adapter covers only expo-router itself".
2. **Private import.** `react-native/Libraries/Components/TextInput/TextInputState`
   (from `@expo/ui`, tomotv) needs a Roku adapter.
3. **`react-native-keyevent` has no adapter.** hoppix-tv and multi-tv read the TV remote
   through it (Android variants of their remote-control managers). On Roku its native
   module is a stub, so an app that routes spatial navigation through it would get no
   keys. The Roku remote already arrives as `useTVEventHandler` events; a shim that
   delivers the same keys to `KeyEvent` listeners is the missing piece. Not yet observed
   on a Roku, because the apps crash first.
4. **`react-native-drawer-layout`'s native variant.** Not an Expo module, but it is
   what follows A3 for any React Navigation drawer; see C1.

### C. Reanimated, no-equivalent stubs, public exports

1. **Reanimated exports missing at base**, needed by `react-native-drawer-layout`'s
   native variant (React Navigation 7 drawer): `useAnimatedProps`, `ReduceMotion`,
   `runOnJS`, `withSpring`. Agent C's branch adds `withSpring` and the worklets
   functions; re-check `runOnJS`, `ReduceMotion` and `useAnimatedProps` after merge.
2. tomotv also imports `react-native-gesture-handler/ReanimatedSwipeable`; the build
   stops with "adapter covers only react-native-gesture-handler itself".

### Not an area: diagnostics (fixed here)

`ROKU_RENDER_ERROR` and `ROKU_HOST_ERROR` printed only the message, so "n is not a
function" gave no place to look. They now add the first five stack frames
(`/source/compiled/index.js:49:31552`), which map through the SDK debug source map.
That is how A5 was found.

### Unexplained

After `require-condition`, hoppix-tv fails on its first focus move with
`Minified React error #321` (invalid hook call) inside `AB` called from a
component. The usual cause is two copies of React or a hook called outside a render;
not yet traced. The next step is a development-profile build for the readable message.

## What the harness showed about the method

- Unmodified apps need no changes to build once A, B and C land; the three
  apps' blockers are all in a short list above (10 distinct gaps), none is "the app
  must change".
- The lab accepts an external app directory now: it no longer links the checkout's
  `node_modules` into an app that has its own, and finds the journeys in
  `compatibility/north-star/<id>/journeys.json`.
- A pattern expectation passes on the error screen. Journeys for apps that may
  crash must exclude it (`{"pattern": "^(?!roku-error)."}`).

## Repeating this

```sh
pnpm north-star all                      # fetch, install (scripts off), overlay, build
pnpm north-star overlay --app=hoppix-tv --probe=ttf-empty
pnpm north-star build --app=hoppix-tv
# on the Roku, only through the lab and the device lock:
heavy --roku ns-hoppix -- pnpm lab:device --app=<apps dir>/hoppix-tv/packages/example \
  --journey=explore --rollback="$(cat <lab checkout>/.local/roku-dev-builds/best.txt)"
roku-dev recover
```

Apps are large (about 1 GB installed each); the script refuses to install below 29 GiB
free and the clones live in the main checkout's gitignored `.local/north-star-apps`.
Install and overlay each app only while it is being built, then delete its `node_modules`.

## After round 2

Code-only work on branch `compat/north-star-gaps` (from `c81a94e`). None of the three apps was
installed or rebuilt: the disk could not hold about 1 GB per app and the device was in use. So
nothing below is an app result. Each item is closed in code with a host or build test; whether
an app then gets further is for the next run (commands at the end).

### Closed in code

| Gap                                                   | What changed                                                                                                                                                                                                                                                                                                                                     | Evidence                                                                                              |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| A7 SDK stage packages at the app root                 | `@roku-sdk/tooling`, `dev-tools`, `rsg-ts` and `@expo-google-fonts/inter` are now dependencies of `react-native-roku` (were dev dependencies). The build uses the app's copy, else react-native-roku's own, for `rk.mjs`, `sharp`, fonts and doctor, and links the missing `@roku-sdk/*` into the generated host's `node_modules` under `.roku`. | `build/toolchain.test.mjs` (a fixture app with no SDK packages); a real SDK run reached type checking |
| A8 test files scanned as routes                       | Route discovery skips `__tests__` and `__mocks__` folders, `*.test.*`, `*.spec.*`, `+middleware` and `+native-intent` (`+api`, `+html`, `.d.ts` already were). Expo Router's own context does not exclude tests; a TV build must not bundle one.                                                                                                 | `build/expoRoutes.test.mjs`                                                                           |
| B1 `expo-router/react-navigation` (28 files)          | Adapter with the hooks, themes, link helpers, action creators and a few elements, answered by this package's router. `expo-router` itself now also exports themes, `useRoute`, `useRoutePath`, `useScrollToTop`, `Label`, `Icon`, `Badge`, `VectorIcon`.                                                                                         | `src/navigation/expoRouterSubpaths.test.ts`, `build/subpathAdapters.test.mjs`                         |
| B1 `expo-router/unstable-native-tabs`                 | `NativeTabs` and `NativeTabs.Trigger` (Label, Icon `src`, Badge, `hidden`) draw this package's `Tabs`; platform-only options and `sf`/`drawable`/`md` icons are ignored with one warning each kind.                                                                                                                                              | same                                                                                                  |
| B2 private `TextInput/TextInputState`                 | Maps onto the TextInput that has its keyboard open: `currentlyFocusedInput`, `currentlyFocusedField`, `focusTextInput`, `blurTextInput`, `isTextInput`, `registerInput`, `unregisterInput`.                                                                                                                                                      | `src/react-native/privateImports/privateImports.test.ts`, `build/privateImports.test.mjs`             |
| B3 `react-native-keyevent`                            | Adapter: down and up as `{ keyCode, action, pressedKey }` with Android key codes, each repeat of a held key as `onKeyMultiple` (`repeatcount`), one listener per kind, `remove*` functions, never consumes a key.                                                                                                                                | `src/react-native/keyEvent.test.ts`                                                                   |
| C2 `react-native-gesture-handler/ReanimatedSwipeable` | The subpath and `/Swipeable` draw their children and no panels, warn once; `close`, `openLeft`, `openRight`, `reset` do nothing.                                                                                                                                                                                                                 | `src/react-native/gestureHandlerSwipeable.test.ts`                                                    |
| A3 / B4 drawer layout (web `Drawer.js` chosen)        | Inside `react-native-drawer-layout`, `.native` then `.android` files win (esbuild and Metro); `@react-navigation/drawer` takes its `.native` `addCancelListener`. The global platform file order is unchanged. Checked with the real `react-native-drawer-layout@4.2.13` and `@react-navigation/drawer@7.14.5`: both render on the host runtime. | `build/drawerLayout.test.mjs`, `build/metro.test.mjs`; the real packages were checked by hand, once   |

### Still open

- **A4, `.android` loses to the plain (web) file in app code.** hoppix-tv's
  `RemoteControlManager.ts` (web, uses `window`) still wins over `.android.ts`. This is an
  owner decision about the platform file order and was not changed.
- **hoppix-tv `Minified React error #321`** on the first focus move is still untraced. The
  next step is a development-profile build for the readable message.
- **Not seen yet:** what each app hits after these gaps. tomotv in particular had only its
  first blockers listed; its later imports are unknown until a build runs. Every device run
  still ended on the error screen, so there are no journeys with exact control names yet.
- **Apps that pass focus to the remote themselves** (react-tv-space-navigation) now receive
  keys through `react-native-keyevent`, but rnr's own focus engine also moves focus on the
  same keys. Whether that double handling matters is for a device run to show.
- **`@types/react` and `@types/node`** still come from the app (the generated tsconfig lists
  them in `types`). TypeScript apps normally have both.
- A full SDK build of a fixture app was not completed here: the worktree has no built
  declarations, so the SDK type check stops on a type error in react-native-roku's own
  source (`src/graphics/RoundedBorder.tsx`), with or without the SDK packages at the app root.
  A packed build has declarations.
- `pnpm-lock.yaml` was edited by hand to move the four packages to `dependencies`; confirm
  with `pnpm install --lockfile-only` online.
- `scripts/north-star.mjs` still symlinks `@roku-sdk` and `@expo-google-fonts` into each
  overlay. That is no longer needed; drop it on the first run to prove the new path.

### Re-running when disk allows

Each install needs about 1 GB and the script refuses below 29 GiB free, so free at least
that before running:

```sh
df -h /                                 # at least 29 GiB free
pnpm north-star all                     # fetch, install (scripts off), overlay, build all three
pnpm north-star overlay --app=tomotv && pnpm north-star build --app=tomotv   # one app at a time
# only through the lab and the device lock:
heavy --roku ns-tomotv -- pnpm lab:device --app=<apps dir>/tomotv \
  --journey=explore --rollback="$(cat <lab checkout>/.local/roku-dev-builds/best.txt)"
roku-dev recover
```

Delete each app's `node_modules` after its build. No probe is needed any more for `.ttf`,
JSX in `.js`, the require condition or `native-first`; the `android-first-app` probe still
shows what follows the open `.android` question.

## After round 3

Measured on 2026-12-01 on branch `dev/north-star-3` (from `8108cdc`, the head of
`integration/0.86.0-rc.1`), on a Roku Ultra (firmware 16.0.4), through the lab only. Each app was
fetched, installed (scripts off), overlaid and built alone; its `node_modules`, `.roku` and `dist`
were deleted before the next one. Only `roku.config.json` was added to an app. A **probe** is a
diagnosis-only change to the overlay's copy of the build (`scripts/north-star.mjs` `probes`); a
result that needed one is labelled.

### Result at a glance

| App                 | Build at `8108cdc`                                                                | Build after round 3                                     | Renders                                                                                                                        | Journeys                                                                                                                                               |
| ------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| tomotv `7a0af7b`    | fails: 28 errors, 3 distinct names (then a font file name clash in the SDK stage) | builds (9.9 MB ZIP); 5 packages with native code warned | yes: Who's watching, then Home with the demo server's libraries, tab bar and shelves; a library folder opens (after six fixes) | **`home-focus-right`, `home-open-back` and `explore` pass** in one run                                                                                 |
| multi-tv `fdc5a7d`  | builds, no change needed, no warnings                                             | same                                                    | yes: hero, rails and drawer labels; keys do nothing at base (A4)                                                               | `explore` passes vacuously (focus is one root control). With probe `android-first-app` the second Right ends on the error screen (`C04_RASTER_BUDGET`) |
| hoppix-tv `7e31e42` | builds, no warnings (50 MB ZIP)                                                   | same                                                    | at base: startup error `window` (A4). With probe `android-first-app` and two fixes: Home with rows, 32 s start                 | `explore` passes vacuously (focus is `reactRoot`); keys act on the UI (rows scroll) but the lab cannot see the focus                                   |

tomotv has two focus-checked journeys that pass with exact control names (open a library from Home and
come back with Back; move to the next card and back). multi-tv and hoppix move focus inside a
spatial-navigation library, so the lab sees one root control and no exact-name journey exists for
them.

### tomotv

1. **Build, first run.** esbuild stopped on 28 errors with three names: `useNavigationContainerRef`
   from `expo-router` (3 files), `useHeaderHeight` from `expo-router/react-navigation` (24) and
   `SafeAreaListener` from `react-native-safe-area-context` (1). Fixed (below).
2. **Build, SDK stage.** `Font naming conflict: "font-0.ttf" is imported from multiple locations`:
   the app's configured font and the icon fonts both wrote `font-0.ttf` (in `generated/fonts` and
   `generated/fonts-icons`). Fixed: the icon fonts are `icon-font-N.ttf`.
3. **Render 1.** The channel started, and the app's error boundary caught
   `_i.loadAsync is not a function`: expo-image's `Image.loadAsync` was missing. Fixed.
4. **Render 2.** The first screen was the folder route `[folderId]` ("Unable to Load"), not the
   library. The root stack guards `(tabs)` while signed out and declares `who-is-watching` next;
   Expo Router lands on the first declared screen that is open, and this router took the first
   file of the folder (`[folderId]` sorts first). Fixed.
5. **Render 3.** On Who's watching, choosing the Demo face failed with `Property 'setImmediate'
doesn't exist` (the app's shelves call the global). Fixed.
6. **Home, first key.** The demo server connects (network needed) and Home shows the tab bar
   (Home, Live TV, Search, Settings) and the shelves. The first card has focus (`:rp8:` in this
   build; the ids come from React `useId` and shift with mount order). Right then raised an
   uncaught `TypeError: right operand of 'in' is not an object` and focus was lost. The firmware
   printed only the message, so the host now reports an error from a key handler with its stack
   (`ROKU_HOST_ERROR input`). The stack pointed at `TVFocusGuideView`'s `destinations`: the app
   passes the number `findNodeHandle` returns, which react-native-tvos allows, and the lookup
   used `"current" in destination`. Fixed.
7. **Library folder.** Select on the first card opened a folder screen that failed to render:
   `C05_LIST_VIEWABILITY_PAIRS`, a FlatList with `viewabilityConfigCallbackPairs`. The first pair
   is honored now and further pairs warn once (a KEEP became a DEGRADE in the failure policy).
   Then the Live TV guide's `Animated.attachNativeEvent` was not a function; it exists now and
   does nothing, with one warning.
8. **Warned at build:** `@expo/ui`, `expo-blur`, `expo-clipboard`, `expo-file-system` and
   `expo-haptics` contain native code that Roku cannot load. Not hit in the screens above.

The device now holds a demo session in tomotv's own storage (the `dev` channel's registry section);
no other channel's data is touched. The journeys start from that state and need network. One thing is
still odd: after `home-open-back`, `explore` (Right, Right, Down, Down, Left, Up) never moves focus
off `:rp8:`, while `home-focus-right` moves it to `:rp9:` on a fresh launch; a Back may leave the
first card focused with the folder screen still mounted. Not traced.

### multi-tv

Builds with no change. The page renders (hero poster, three rails, drawer with account and menu
labels). Roku picks `RemoteControlManager.ts` (web, never emits a key) over
`RemoteControlManager.android.ts`, so the app takes no key (A4; owner decision, unchanged). With
probe `android-first-app` the keys act: the first Right changes the screen, the second ends on
Roku's error screen with the uncaught `[Roku C04_RASTER_BUDGET] Visible text exceeds the beta raster
budget`. Before the first key the page already holds five text rasters of 0.6 MB or more each at
logical size (1818x82 for a rail title, 1088x152 for the hero title), about 3 MB; the 8 MB budget
at 1080p runs out when the hero text changes while the old one is still held. `failure-policy.md`
keeps this code as KEEP and notes the owner may want a smaller-bitmap fallback. **Open.** Owner:
text raster (a fallback that draws smaller, or shorter bitmaps for short text in a wide box).

### hoppix-tv

Builds with no change and no warning, but the ZIP is 50 MB: 42 full-size PNGs (47.7 MB). Two
effects on the device: the installer dropped the upload once (`installer reply lost (fetch
failed)`), so a run needed a second attempt, and the first React commit took 32 s, over the lab's
30 s limit. The lab has `--timeout-ms` now.

- At base the channel stops at startup with `Property 'window' doesn't exist` in
  `RemoteControlManager.ts` (A4, as in round 1).
- With probe `android-first-app` it rendered and then failed with **React error #321**. The
  development build says only "Invalid hook call"; the frames, mapped through the debug source map,
  show `App.tsx`'s `const RenderMenu = (props) => <Menu {...props} />`, compiled by the React
  Compiler (on by default for the app's own files) to call `useMemoCache`, and called as a plain
  function by React Navigation's `tabBar` inside a context consumer. React throws there. It is not
  a React version mismatch: the app has React 19.0.0 and rnr's reconciler needs 19.2; building
  with rnr's own React 19.2.8 gave the same error, and the fix below works with the app's 19.0.0.
  Fixed: `react/compiler-runtime` resolves to a copy that gives such a call a fresh empty cache.
- Next: `Property 'document' doesn't exist` from `@react-navigation/native`'s web
  `useDocumentTitle` (version 6 points its `react-native` entry at `src`, and the `.native` leaf
  rule only matched `lib`). Fixed.
- Then: Home renders ("Hoppix", "Popular", numbered cards). Keys change the UI (rows scroll, the
  "Classics" row appears) with no error. Focus lives in react-tv-space-navigation, so the lab sees
  `reactRoot` only.

### Fixed here (code, with tests)

| Commit    | Change                                                                                                                                   | Tests                                                                        |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `f9f8142` | Icon fonts are written as `icon-font-N.ttf`, so an app with its own fonts and an icon set builds                                         | `build/fontVariants.test.mjs`                                                |
| `c7f61e4` | `setImmediate` and `clearImmediate` exist, as in React Native                                                                            | `src/services/nativeTimers.test.ts`                                          |
| `df252db` | A stack whose routes are all protected falls back to the first screen the layout declares                                                | `src/navigation/expoRouterApi.test.ts`                                       |
| `15d89bf` | `useNavigationContainerRef` (root state, current route, `state` event), `useHeaderHeight` (0), `SafeAreaListener`, `Image.loadAsync`     | `expoRouterSubpaths.test.ts`, `systemAndInsets.test.ts`, `image.api.test.ts` |
| `180b3ae` | The `.native` leaves of `@react-navigation/native` and `drawer` also apply to a `src` folder                                             | `build/reactNavigation.test.mjs`                                             |
| `cd80cf6` | A compiled component called as a plain function recomputes, with one development warning, instead of "Invalid hook call"                 | `src/react-native/compilerRuntime.test.ts`                                   |
| `6ff8dbe` | `pnpm lab:device --timeout-ms=N`                                                                                                         | `build/lab-device.test.mjs`                                                  |
| `153aade` | A key handler that throws is reported as `ROKU_HOST_ERROR input` with its stack, and the app goes on                                     | `src/scene/SdkHost.test.ts`                                                  |
| `dd98030` | `TVFocusGuideView` destinations may be the numbers `findNodeHandle` gives                                                                | `src/react-native/tvFocusGuide.test.ts`                                      |
| `92c2489` | FlatList uses the first of `viewabilityConfigCallbackPairs`, with one warning for the rest (`C05_LIST_VIEWABILITY_PAIRS` is DEGRADE now) | `src/react-native/flatListViewability.test.ts`                               |
| `61b0e40` | `Animated.attachNativeEvent` does nothing and warns once                                                                                 | `src/animation/legacyAnimated.test.ts`                                       |

### Still open, by owner

| Gap                                                                                                                                                                   | Seen in               | Owner                           |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- | ------------------------------- |
| A4: `.android` (and `.native`) lose to the plain web file in app code                                                                                                 | multi-tv, hoppix-tv   | owner decision (platform order) |
| Spatial-navigation libraries keep focus in JavaScript; the lab sees one root control, so no exact-name journey is possible                                            | multi-tv, hoppix-tv   | lab and focus engine            |
| After Back from a folder, arrow keys on the first card do not move focus (`explore` after `home-open-back`)                                                           | tomotv                | focus engine                    |
| `C04_RASTER_BUDGET` is a crash (KEEP) on a normal page after one focus move                                                                                           | multi-tv (with probe) | text raster                     |
| No downscaling of static images: 47.7 MB of PNG in the ZIP, a flaky 50 MB upload and a 32 s first commit                                                              | hoppix-tv             | build pipeline (assets)         |
| The build uses the app's React: nothing warns when it differs from the reconciler's (19.2); the overlay harness cannot give rnr its own React inside a yarn workspace | hoppix-tv (19.0.0)    | build pipeline                  |
| Control names such as `:rp8:` come from `useId`; they shift with mount order, so a journey on an app without `nativeID` is fragile                                    | tomotv                | lab (journeys)                  |
| Packages with native code and no Roku version: `@expo/ui`, `expo-blur`, `expo-clipboard`, `expo-file-system`, `expo-haptics`                                          | tomotv                | Expo modules                    |

### Journeys

Final check at `82cd316` plus the journey change below, through `pnpm north-star fetch`, `install`,
`overlay` and `build` (no probe, 53 s build) and the lab: all three tomotv journeys passed in two
consecutive runs. One earlier run at `82cd316` failed `home-open-back` (Select on `:rp8:` did not
open the folder in 6 s, straight after `home-focus-right`); the journey now rests 2.5 s on the
card before Select. If it recurs, the app is ignoring a press that follows a focus move.

`compatibility/north-star/tomotv/journeys.json`, run in this order in one lab run, all passing:
`home-focus-right` (first card `:rp8:`, Right to `:rp9:`, Left back), `home-open-back` (Select on
`:rp8:` opens the folder in 2.5 s, Back returns to `:rp8:` in 5.4 s) and `explore` (any screen). `multi-tv` and `hoppix-tv` keep `explore` only: with one
focusable root control there is nothing to check, and the report says so rather than invent names.

### Repeating this

```sh
pnpm north-star fetch --app=tomotv && pnpm north-star install --app=tomotv --min-free-gib=28
pnpm north-star overlay --app=tomotv && pnpm north-star build --app=tomotv
# only through the lab and the device lock; a large app needs --timeout-ms:
heavy --roku ns3-tomotv -- pnpm lab:device --app=<apps dir>/tomotv --zip=<its dist/roku-app.zip> \
  --journeys=compatibility/north-star/tomotv/journeys.json --timeout-ms=120000 \
  --rollback="$(cat <lab checkout>/.local/roku-dev-builds/best.txt)"
roku-dev recover
```

While iterating, copy `src`, `build` and `compatibility` from the checkout into
`node_modules/react-native-roku` of the overlay and rebuild; the copy undoes a probe, so apply it
again afterwards.
