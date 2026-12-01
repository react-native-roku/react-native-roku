# North-star apps: where an unmodified TV app stops

The goal: an unmodified open-source React Native or Expo TV app builds with
react-native-roku, runs on a Roku and passes focus-checked journeys, so the
Roku-only code in a product such as Player trends to zero. This report is the first
measurement. Nothing here was changed in the apps: the only file added to each is
`roku.config.json` (kept in this folder). Reproduce with `pnpm north-star all`
(see `scripts/north-star.mjs`); the apps, commits and licenses are in `apps.json`.

Measured on 2026-11-30 against `1d40a72` (integration/0.86.0-rc.1) plus this
branch's one-line `nodePaths` fix, on a Roku Ultra (firmware 16.0.4). Device runs
went through the lab (`pnpm lab:device`, focus-checked key presses only).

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
result that needed one is labelled. Probes: `ttf-empty`, `js-jsx`, `native-first`,
`android-first-app`, `require-condition` (see `scripts/north-star.mjs`).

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
  --journey=explore --rollback="$(cat <player>/.local/roku-dev-builds/best.txt)"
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
  --journey=explore --rollback="$(cat <player>/.local/roku-dev-builds/best.txt)"
roku-dev recover
```

Delete each app's `node_modules` after its build. No probe is needed any more for `.ttf`,
JSX in `.js`, the require condition or `native-first`; the `android-first-app` probe still
shows what follows the open `.android` question.
