# Changelog

## Unreleased

## [0.88.4-rc.3] - 2027-01-01

Upgrading from 0.88.3? This preview removes bundled adapters. Check
[which libraries need a replacement](docs/library-support.md#does-not-load-yet)
and save your lockfile before trying the [migration](docs/upgrading.md#migrating-to-the-platform-only-candidate).
Keep 0.88.3 if your app depends on a missing adapter.

- Update the build tool overrides for glob, minimatch, ws and js-yaml in new apps. Existing
  apps can use the [workspace settings](docs/upgrading.md) to refresh their lockfile.
- Removed the deprecated Planned renderer. Direct handles source imports, previews,
  packaged channels and tests. Remove any `planned` setting from `RNR_ENGINE`
  and `roku.config.json` before rebuilding. The native focus router remains optional.

- Leave rounded surfaces without a fill or a border out of the frame. A Roku on
  OS 16 draws about 250 rounded Rectangles in one frame and turns everything
  drawn earlier black after that. Unpainted surfaces counted toward it.
- Keep focus in a virtualized list whose next items are not mounted yet, or are
  scrolled out beside a nearer control. Quick arrow presses could reach a
  control outside the list, such as a side menu.
- Keep the children of a `View`, and of a `Pressable` with a border, mounted
  when its `backgroundColor` appears or goes away. React remounted them, which
  restarted a video inside.
- Report the remote's Instant Replay key as `instantReplay` through
  `useTVEventHandler` and `TVEventHandler`. It was dropped before.
- Draw the children of a rounded, clipped View with square corners after one
  second when its mask bitmap is not made yet. They stayed hidden for up to 30
  seconds while other rasters were ahead of it, such as beside a playing video.
- Show a screen hidden with `display: "none"` again when the same update removes
  a view whose own child went away while it was hidden. That stopped the app with
  `STALE_NODE`.
- Add an optional `sync` view to the storage sections that library bindings
  receive, for libraries with a synchronous API. It is `undefined` for the
  `secure` section and on hosts without synchronous storage.
- Accept a number for the `TextInput` prop `placeholderTextColor`, as React
  Native does.

## [0.88.4-rc.2] - 2026-12-24

- Observe one descendant video through `SceneVideoObserver` in the stable
  primitives entry. See [migration](docs/upgrading.md#moving-video-integrations-from-the-preview)
  for the removed companion wrapper.
- Add sidecar captions, bandwidth limits, native DRM parameters, optional
  Widevine manifest entries and prebuffer status. See [video fields](docs/compatibility.md#video-content-fields)
  for units and limitations.
- Check referenced types and new member introductions in the binding report.
  Explicit binding levels also set a lower bound on declared peers.
- Export the `ViewProps` type so wrappers inherit `View` styles.

### Changes since the public rc.0 preview

**Beta exception in 0.88.4.** This patch removes the adapters bundled in
0.88.3. Install the original libraries and their Roku bindings before upgrading.

**Moving from rc.0.** Replace scoped aliases and overrides with the original
libraries. Keep `@react-native-roku/react-native-css-interop-roku@0.2.7` aliased
as `react-native-css-interop`. Its old renderer peer can trigger a warning.
Use Expo Status Bar directly. For Reanimated, install the original
`react-native-reanimated@4.7.1` and `react-native-worklets@0.13.0`.
Roku selects Reanimated's native style helper. Neither animation library
needs React Native Web or a Roku binding. Install the preview pair as
direct dependencies.

```sh
pnpm add -E react-native-roku@0.88.4-rc.2 @react-native-roku/adapters@0.88.0-rc.1
```

- Views now apply transform arrays passed to `setNativeProps`, including
  translation combined with opacity.
- Binding API 1.6.0 records the types and first renderer release of each
  stable import. A declared renderer range that admits versions missing a
  required name fails the build. Use the selected video, gradient and
  device operations from `react-native-roku/primitives`.
- Use `loadBinding` from `react-native-roku/testing/binding` to run a
  library's factories in Node. [Try the Screens view](docs/add-roku-support.md).
  The companion now supplies just the native stack view for Screens.
  Private React Native dependencies are tracked in the version intake report.
- Keep normal library imports. Import Roku-specific Video extensions from
  `@react-native-roku/adapters/video`. Use Expo Router's own API. Replace
  custom RouterStore and RokuRouterProvider integrations with Expo Router.
  Against the retired Roku entry, Expo Router added 11.5 MiB on the Stick
  and 11.4 MiB on the Ultra. Ultra console launch rose by 1.49 seconds.
  Before we removed the Reanimated and Worklets bindings, the full reference
  app used 12.8 MiB more on the Stick and 12.7 MiB more on the Ultra than
  the same screens on 0.88.3. Switching to the original Reanimated and
  Worklets packages added 43,101 bytes of SDK JavaScript to that app.
  For file-based routing or Expo Font, select `@react-native-roku/adapters`
  once in `buildPlugins`. Plugins run on the build machine.
- Review your dependencies. Direct dependencies can now run setup, read the
  app manifest and replace library files without a `trustedLibraries` entry.
  For transitive providers that need these permissions, specify a name or range.
- Binding level 1 is the default. Unsupported levels stop the build.
  Renderer peer mismatches warn. For each native name, an app override wins,
  followed by the library's own binding, then a companion's binding.
- Review build warnings and the [library guide](docs/library-support.md).
  Test the operations you use on a Roku running OS 16 or later. The beta SDK
  allows sideloading only. To roll back, restore your previous dependencies,
  renderer, configuration and lockfile together.

### More libraries run their own JavaScript

Screens, Gesture Handler, Expo Image and Expo File System now use their
original entries. Across the companion's 21 libraries, replaced entries
fell from five to one. Three shared-file replacements remain. Replacements
shrank from 1,497 to 621 lines. Four platform files still fill existing
per-platform choices (53 lines).

On a Streaming Stick, the four library screens used 1.449, 5.175, 0.188 and
0.265 MiB more anonymous memory respectively. All 371 same-device screenshot
comparisons matched byte for byte across eight builds on the Stick and Ultra.
See the [measurements and remaining limitations](docs/library-support.md#what-changed-in-0884-rc2).

## [0.88.4-rc.0] - 2026-12-21

- Use this preview to test independently packaged adapters. Stable 0.88.3
  retains the bundled adapters. Stay on stable until compatible versions
  of the libraries your app needs are available.

- Reject conflicting package copies and validate selected build plugins before
  loading them. Respect platform file preferences in linked workspaces.
- Move font diagnostics to the optional Expo Font plugin. Use package overlays
  for individual native files and named public `@env` imports for build values.

- **Migration required.** The platform archive ships React Native and public
  host primitives. Replace third-party adapters with packages that declare
  their own Roku support. Roll back by restoring the previous lockfile and
  renderer. See [the migration guide](docs/library-support.md#ownership-and-migration).

- Let libraries supply their own Roku entry, native modules and views in both bundlers.
  Custom launchers can share the generated app's registration code.
  The private integration prototypes now live outside the renderer.
- Resolve icons with both a full-size fallback and an explicit `@1x` file
  consistently across Metro and esbuild, including React Navigation icons.
- Queue `scheduleOnRN` and `runOnJS` callbacks. Code that relied on synchronous
  completion must wait for the callback.
- Stabilize [native registration for library authors](docs/library-support.md).
  Companion manifests and file overlays remain experimental.

## [0.88.3] - 2026-12-21

- Preserve unreadable MMKV records and reject changes until the right key is supplied.
- Apply scoped SDK fixes in standalone npm and pnpm apps without existing policies.
  Review the workspace override examples in docs/upgrading.md for other apps.
- Approve library setup, manifest access and cross-package file changes with
  trustedLibraries. Enable C03_NATIVE_COMPONENT to fail on missing native views.
- Filter private Expo settings in static configuration. For react-native-config,
  list public keys in dotenvImports in roku.config.json before upgrading.
- Isolate installer credentials from builds. Reject unsupported SecureStore
  namespaces before accessing default records. Keep default keys readable.
- Throw on missing required native modules and unsupported native operations.
  Use optional lookup to detect unavailable features.
- Include notices in channel ZIPs and reserve line tags for stable releases.

## [0.88.2] - 2026-12-20

- Authenticate with the developer installer before uploading the ZIP. This
  avoids a failed sideload when the device closes the first request early.
- Start new apps with a TV catalog and focusable cards. Select the counter,
  form or episode list with `--template=counter`, `--template=settings` or
  `--template=stream`. Existing apps keep their entry point.
- Show alternatives for unsupported APIs in audit output.
- Keep video events and seeks with the active source, handle load failures
  and detach released Expo players. See the RC2 notes below for details.

## [0.88.2-rc.2] - 2026-12-20

- Keep playback events and seeks with the source that issued them. Replacing
  an Expo video starts a new session even for the same URL. Releasing the player
  detaches its video while the view stays mounted.
- Keep failed loads from firing successful end events in the built-in
  react-native-video and expo-video adapters. Stop callbacks from an old source
  when a listener switches videos.
- Cancel pending seek and pause work when playback stops, ends or fails. A
  rejected seek leaves the previous request in place.
- Reject malformed request headers before sending audio or video to the device.

## [0.88.2-rc.1] - 2026-12-10

- Let an app keep a library on react-native-roku's built-in adapter even when a companion for
  it is installed, experimental: `"keepAdapters": ["expo-secure-store"]` in `roku.config.json`.
  The companion's declarations for that library are not applied (no modules, views, setup or
  replaced files), so the library's imports resolve to the adapter in both bundlers, while the
  companion's other libraries keep their real JavaScript. An app can then move the libraries of
  one companion one at a time, and move one back. The build lists the kept libraries, warns when
  an entry changes nothing, and warns when a kept library's setup in the companion does not run.
  A name without a built-in adapter stops the build. See
  [the 0.88.2-rc.1 guide](https://github.com/react-native-roku/react-native-roku/blob/v0.88.2-rc.1/docs/library-support.md#keeping-a-library-on-its-adapter).
- Include the built-in native modules only for libraries the app installs. The Roku halves of
  `@amplitude/analytics-react-native`, `@segment/analytics-react-native`,
  `@segment/sovran-react-native`, `react-native-encrypted-storage`, `react-native-fs`,
  `react-native-keychain`, `react-native-purchases`, `react-native-track-player` and
  `react-native-vector-icons` used to sit in the `NativeModules` table, so any app that read
  `NativeModules` bundled and ran all of them (about 73 KB of JavaScript, about 0.8 MB of
  memory and about 60 ms of launch on a Roku Ultra). The
  generated entry now registers each one by name, as a library's own module is, when its
  library is installed, and `NativeModules`, `TurboModuleRegistry.get` and `getEnforcing` find
  it as before. Without the library the name reads as the usual warning stub, and the warning
  names the package that includes it. A name an installed library or companion declares wins.
  `NativeModules` itself now holds only `RokuCapabilities`, and an app that mounts without the
  generated entry registers what it needs with `registerNativeModule`. See
  [the 0.88.2-rc.1 guide](https://github.com/react-native-roku/react-native-roku/blob/v0.88.2-rc.1/docs/library-support.md#built-in-native-modules).
- Let an installed library supply its own Roku native module by name, experimental.
  A library lists modules under `"react-native-roku": { "nativeModules": { ... } }` in its
  package.json, each pointing at a file whose default export builds the module from a
  `RokuPlatform` (version one offers `storage(section)`). The generated entry registers each
  one with the new `react-native-roku/native` export and the file loads on the first
  `TurboModuleRegistry.get`, `getEnforcing` or `NativeModules[name]` lookup, ahead of Roku's
  own module of that name. A package that declares modules keeps its real JavaScript instead of
  its adapter and gets no native-code warning, and the build lists the modules and their
  library. Its `.native` files win over its plain files, as on other React Native platforms.
  Apps whose libraries declare nothing build the same entry and bundle as before.
  `NativeModules` is no longer a frozen object; it still refuses writes and deletes. See
  [library support](docs/library-support.md).
- Let an installed library supply its own Roku native view by name, experimental. A library
  lists views under `"react-native-roku": { "nativeComponents": { ... } }` in its
  package.json, next to `nativeModules` or alone. Each file's default export builds a React
  component from a `RokuPlatform`; the generated entry registers it with the new
  `registerNativeComponent` export of `react-native-roku/native`, and the file loads on the
  first `requireNativeComponent`, `codegenNativeComponent` or `NativeComponentRegistry.get`
  lookup of the name, including the private `react-native/Libraries/...` imports. A package
  that declares views is treated like one that declares modules: no adapter, `.native` files
  win, no native-code warning, and the build lists its views. Two libraries that declare one
  view name stop the build. `RokuPlatform` gains `viewHandle(root, methods)`, which makes the
  ref handle of such a component: the node handle, measure and focus methods of the View it
  renders, plus its own methods. Names nobody registered, and apps whose libraries declare
  nothing, behave and bundle as before. See [library support](docs/library-support.md).
- Let one companion serve several libraries, run setup before the app, replace single library
  files and declare absent native modules, experimental. The companion's package.json
  `"react-native-roku"` field takes `"libraries": { "<library>": { ... } }`, one section for each
  library (`"for"` with the same keys still means one section), and a section may add `setup`
  (a file whose default export runs with the platform after every registration and before the
  app's code, and whose throw is only a warning), `files` (a library file, named by its path
  without platform suffix or extension, that the companion replaces in both bundlers; the key must
  match a file of the installed library or the build stops, and the build message counts the
  replaced files), `nativeFiles: false` (the library is supplied but keeps the default file order),
  `appManifest: true` (the app's config is bundled for `platform.appManifest`; any declaring
  package may use it) and a `null` module name (the name is known and absent: `NativeModules` reads `undefined`,
  `TurboModuleRegistry.get` gives `null`, `getEnforcing` throws React Native's error, with no
  warning, and a real module of that name wins). `react-native-roku/native` gains
  `declareNativeModuleAbsent`, `provideAppManifest` and `runNativeSetup`, and `RokuPlatform`
  gains `appManifest`, `linking`, `launch` and `fonts`. Both bundlers replace
  `process.env.EXPO_OS` with `"roku"`. Apps whose packages use none of the new keys build the same
  entry and bundle as before. See [library support](docs/library-support.md#one-companion-for-several-libraries).
- Let a separate companion package give Roku support to a library the app's author does not
  own, experimental. The companion's package.json adds `"for": "<library>"` next to
  `nativeModules` and `nativeComponents`, and the app installs both. When the library is
  installed it is treated as a library that declared the modules and views itself (no adapter,
  its `.native` files win, no native-code warning), and the build message names both
  packages. When it is not installed the companion is not used and the build says so once.
  The companion's `peerDependencies` range for the library is checked and a mismatch only
  warns. The build-time range check is a small built-in matcher with node-semver's
  prerelease-inclusive rules, so no dependency is added. Nothing changes at run time.
- Load Yoga and lay out the first screen with less compile work on Roku. The Yoga build's
  asm functions are module-level declarations instead of closures inside one
  function, so a first call no longer copies about 470 bindings of enclosing
  function scopes (74,654 copies over the functions a first layout calls, now
  none), and the embind registration of about 100 methods is replaced by
  classes that call the asm functions behind the dozens the layout code uses.
  Loading Yoga runs 2.6 KB of code instead of 24.9 KB. Layout results are
  unchanged: the 600-tree comparison with the vendored build still requires the
  same value everywhere.
- Keep Yoga's hot reads out of the global object. The Roku build emits the channel as a
  script, where the module-level heap views, Math.fround and the scratch views are
  properties of the global object and each read is a lookup by name; a layout of 350
  nodes made about 760,000 of them. An asm function that reads one of these twice or more
  now copies it into a local variable when it is called (and again after a call that can
  grow the memory), which removes about 60% of those reads. A host test counts them.

## [0.88.1] - 2026-12-08

The first published 0.88 release corrects the documentation and adds npm
keywords. It ships the application code from the unpublished `v0.88.0` tag.

- Start new Roku projects with black text on white, including when adding Roku
  to an existing app. Existing Roku projects keep their colors until they set
  `colorDefaults`.

- Request one garbage collection after a Roku memory warning.

- Format English locale dates and times on Roku firmware with Date stubs. The
  host uses the device time zone or UTC and leaves the full English Intl
  time-zone data opt-in.

- Reduce Direct Yoga work on contained shelves, baseline rows and default
  edges.

- Resolve Expo Router links and display configured stack titles.

- The tested Expo SDK 58 starter uses React Native 0.88.1 and Expo Router.

- Avoid loading the full native module registry when an app only uses event APIs.

- Report startup dialog open and close events for Roku's launch measurement.

- Add AsyncStorage key listing, clearing and JSON merging. Clearing affects only AsyncStorage values.

- Show empty list content while FlatList data or SectionList sections are loading.

- Encrypt MMKV values synchronously with app-supplied keys and keep legacy values readable.

- Use reported Roku facts for emulator and sideload detection. Reject unknown integrity checks.

- Refuse protection methods from missing native modules and Nitro objects.

- Keep fetch response getters readable when firmware omits redirect details.

- Preserve forward playback for delayed reverse repeats of composed animations and ignore auto logical padding.

- Keep the TextInput keyboard usable with zero or oversized text limits.

- Use the renderer’s React 19.3.0 when an app resolves an incompatible React
  version, with the same warning during the build and in `doctor`. Set
  `"rendererReact": false` to keep the app’s version.

- Draw the welcome screen’s lightbulb using a monochrome outline in the
  packaged Inter faces.

## [0.88.0-rc.1] - 2026-12-07

- Review the React Native 0.88.1 and react-native-tvos 0.88.1-0 API surface and
  ship a separate compatibility ledger for the 0.88 line.
- Follow observed system appearance and accept a fallback color in
  `PlatformColor`. Report host focus and remote events where Roku supplies
  the corresponding observation.
- Use a packaged static font face for `Text` and `TextInput`. Roku ignores
  `fontVariationSettings`.

- Use the direct commit engine by default. Set `RNR_ENGINE=planned` or `"engine": "planned"` in `roku.config.json` to use the deprecated planned engine for one release. It will be removed in the next release. The legacy `direct-commit` experiment has no effect.

## [0.86.1]

- Keep the next FlatList row ready in the same update as a remote focus move.
  Reuse measured text during layout when its width stays the same.
- Give visible text priority when a screen opens. Prepare cached masks before
  revealing a covered screen, and keep the fallback Label visible while the
  native Poster loads.
- Reduce renderer work when a directional key is released, and start with a
  smaller Yoga memory arena.
- In 50 Streaming Stick cold launches on development snapshot `e52d1566`,
  median time to ready was 4,811 ms (4,746–5,130 ms), compared with 5,031 ms
  (4,966–5,132 ms) on `0.86.0-rc.6`. Neither run recorded a hang.
- Let Yoga try a second free memory region when an allocation does not fit.
  On the Streaming Stick, picker memory growth fell from +6.51 MiB per 100
  returns on `0.86.0-rc.6` to +0.60 MiB per 100 returns with the fix. The
  fixed build completed 300 returns with zero C04 errors.

## [0.86.0] - 2026-12-07

- The direct commit engine is now the default for Roku builds. It passed all 59
  renderer parity checks.
- The planned engine is deprecated. Set `RNR_ENGINE=planned` or set
  `"engine": "planned"` in `roku.config.json` to use it for this release.
- Reuse native Fonts and lightweight raster Posters to reduce memory growth on
  repeated returns to the profile picker. On the Roku Streaming Stick, picker
  memory still grew by about 6 to 6.5 MiB per 100 returns with direct in the
  release candidate runs. The Roku Ultra measured 4.62 MiB per 100 returns
  on `0.86.0-rc.6` with 4K59.94 HDMI output after the lab move. An earlier
  planned-engine run on the Streaming Stick grew by 1.79 MiB per 100 returns.
- Keep rasterized text visible on repeated returns to Home by using native
  Posters and a fallback Label until each image decodes.
- Install in React Native 0.86 apps that use any React 19.2 patch, including
  the React 19.2.3 pinned by the templates.
- Build the stock React Native welcome screen on Roku. Its documentation links
  leave the screen open because Roku has no browser.
- Fix `ScrollView` clipping the cards below the heading in the stock React Native welcome screen.
- Document the `node-modules` linker for Yarn installs. The doctor command
  reports that setting when it cannot reach the SDK packages in a Yarn project.

### Known issues

- react-native-roku 0.86 requires React Native 0.86. New React Native and Expo
  apps start with React Native 0.88, which the next release line will support.
- Text without a `color` is white on Roku and black in React Native. It is invisible
  on white backgrounds such as Expo's `with-tv` starter. Set a `color` on the text.

## [0.86.0-rc.6] - 2026-12-06

- Keep rasterized text visible on repeated returns to Home. Use the native
  Poster to load each image and show the fallback Label until decoding succeeds.

## [0.86.0-rc.5] - 2026-12-06

- The direct commit engine is now the default for Roku builds. It passed all 59
  checks in the renderer parity ledger.
- The planned engine is deprecated. Set `RNR_ENGINE=planned` when building a
  channel, or set `"engine": "planned"` in `roku.config.json`, to select it for
  this release. The legacy `direct-commit` experiment has no effect.
- Reuse native Fonts and lightweight raster Posters to reduce memory growth on
  repeated returns to the profile picker.
- On the Roku Streaming Stick, picker memory still grows by 5.99 MiB per 100
  returns with the direct engine, compared with 1.79 MiB per 100 returns with
  the planned engine.
- Earlier candidates from `0.86.0-rc.1` through `0.86.0-rc.4` were never published.
- `0.86.0-rc.5` was tagged but never published.
- Let apps opt into native Labels for tracked and shadowed text with `text.fidelity` in `roku.config.json`. Native text uses packaged italic and variant faces and supports per-face bitmap preservation with `text.exactFaces`.

- Ship the English number and date formatters with the Roku runtime. The first CLI
  install skips the full FormatJS locale distributions.

## [0.86.0-rc.4] - 2026-12-03

- Restore native focus-scroll coordinates from committed fields so cached
  layout and raster work stay out of the first-open input path.
- Render in the Roku UI's selected resolution while preserving the logical
  application canvas. Paint eligible HD labels at a readable minimum size
  when they still fit the existing line.

### Added

- `mountApplication` takes `createWebTransport(context)` to build the portable web runtime's
  transport from host ports such as the secure text socket (retired after the content, and when
  startup fails), and the mounted application offers `select()` and a read-only `inputSnapshot()`.
  `bindIntlTimeZone(system)` from `/intl/en` follows the observed device time zone.
- `/preview` exports `bindPreviewRemote`, `observePreviewFocus`, `previewSceneSnapshot` and
  `injectPreviewVideoSample` and `createPreviewDeviceServices`, the remote, focus, status and device-service
  fixtures a custom browser preview needs.

## [0.86.0-rc.3.1] - 2026-12-02

- Apply the channel build profile to SDK-loaded dependencies in custom Roku
  projects so their startup needs no Node process global. Keep React in the
  application bundle when rendering native font images.
- Accept firmware font-family lists that implement the required array
  interfaces. Validate the family before opening a font.
- Preserve and recover native font failures on low-end devices. Bound decoded
  artwork and generated textures to the physical UI and wait for visible
  poster layout before submitting fitted images.

## [0.86.0-rc.3] - 2026-12-02

- Recover text, decorative raster and mask failures with a bounded retry and a
  visible fallback. Bound native image decoding for fitted artwork and prefetch.
- Support stock Expo Router Stack, Tabs and Slot and React Navigation native
  stack with retained focus, route state and deep links. Standard scroll props
  guide directional focus across visible and virtualized lists.
- Install `structuredClone` before app startup, report unavailable WatermelonDB
  SQLite through its callbacks, and run test ChannelStore reads off the render
  thread.
- Resolve canonical Video imports and provide adapters for stock media, file,
  credential and graphics libraries. Isolate library scan installs and add the
  north-star evidence and app source metrics.

### Changed

- A commit that shows or hides a screen that also changed (a card's focus ring as
  Back returns to Home, or something that changed while the screen was covered) is
  planned from what changed in it instead of in full. On a Roku with a large app's home
  screen this removed a second full layout and plan from each Back (5 passes became 3) and cut about 100 ms of walking the removed page; Back itself is about 0.1 s
  faster, and the 0.5 s Yoga layout of the screen that comes back remains.
- A request for focus that waits for a commit is sent in that commit's native
  batch, after what the control needs is written and before the control that had
  focus is removed. Only the newest of several waiting requests is sent.

### React Native 0.86 and web compatibility

- Install UTF-8 `TextEncoder` and `TextDecoder` when the host lacks them. The
  decoder supports split input, BOMs and fatal mode. A portable app with a
  secure device random port also receives missing `crypto.getRandomValues`
  and `crypto.randomUUID` methods before its modules load.
- Supply a cancellable `requestIdleCallback` approximation and fill in missing
  `performance.now` and `performance.mark`. The fallback mark returns a
  timestamp without retaining timeline entries. `setImmediate` forwards
  callback arguments through two-argument host timers.
- Observe asynchronous interaction tasks, abort listeners and portable
  microtasks so a failed callback cannot stop later work. An abort during
  synchronous transport startup no longer leaves a second unhandled rejection.
- Keep `Appearance`, `AppState` and `BackHandler` calls safe before a root.
  AppState focus and blur follow device focus observations. Until a device
  reports accessibility preferences, React Native queries default to reduced
  motion and an inactive screen reader.
- Warn once in development when shared apps request a status bar, vibration
  or the Animated native driver. Missing Alert prompts have their own warning.
  `NativeEventEmitter` can continue with JavaScript events when the native
  module is absent, and stale handles leave replacement listeners intact.
- Keep TextInput usable after unavailable or rejected editor sessions. Native
  file, keyboard and socket tasks report failure or closure through the
  existing reply protocol. Deferred SDK lifecycle and launch failures reach
  the host error reporter. Firmware behavior of these changes remains
  unverified.
- Add host tests for seven previously unprotected React Native inventory
  entries and extend coverage of logical dimensions, scale and system events.

## [0.86.0-rc.1] - 2026-11-30

### Versioning

Versions now follow React Native minors: `0.86.x` supports React Native 0.86
(and react-native-tvos 0.86), and each React Native minor gets its own release
line. The patch number is react-native-roku's own counter within the line.
`0.86.0-rc.1` was prepared for the npm dist-tags `next` and `rn-0.86` and was
never published. An application that stays on React Native 0.86 depends on `~0.86.0`. This
version replaces `1.0.0-rc.5`, the last published candidate: no `1.0.0-rc.6` to
`1.0.0-rc.9` was ever published, and the `1.0.0-rc.*` versions will be
deprecated once this one is published. See [versioning](docs/versioning.md).

Everything since 1.0.0-rc.5 is below. No device run was made for this version
unless a line says so.

### Fixed by the library scan's render step

- `expo-linking` has `createURL`, `parse` and the rest of its functions, and
  `expo-crypto` has `getRandomValues`, `digest` and `digestStringAsync` (SHA-1 and
  SHA-256; another algorithm rejects), so `expo-auth-session` renders.
- A derived value that builds a fresh object each render no longer loops:
  `react-native-reanimated-carousel` hit React error 185.
- Reanimated: `Animated.addWhitelistedUIProps`, the layout animation builders
  (`FadeIn`, `SlideInLeft`, `LinearTransition`, `Keyframe`, and so on, as
  no-ops), `Animated.FlatList`, and a `useEvent` handler that
  `react-native-keyboard-controller` can register. `Animated.FlatList` and
  `Animated.SectionList` also exist on React Native's `Animated`, which
  `react-native-tab-view` needs.
- Native module stand-ins answer what `@react-native-clipboard/clipboard` and
  `react-native-bootsplash` await; `NativeEventEmitter` has `listenerCount` and
  `removeAllListeners`.
- `usePressability` returns handlers instead of throwing (tamagui).
- `ViewPropTypes` and the other prop type objects removed in React Native 0.68
  are exported, with validators that accept every value.
- A `react-native-nitro-modules` adapter: `createHybridObject` gives a stand-in,
  and a method called on a cryptographic object throws instead of returning a
  made-up result.
- A `react-native-svg/css` adapter (`SvgXml`, `SvgUri`, `LocalSvg` and the rest
  draw an empty view).
- A negative `gap` is treated as 0, and a text raster over 2048 px is drawn from
  a smaller bitmap, each with one development warning instead of throwing.
- Two views with the same `nativeID` render, as in React Native, with one
  development warning (`C03_VIEW_ID`) instead of an error. The first view keeps
  the id, so `aria-labelledby`, `accessibilityLabelledBy` and `findNodeHandle`
  resolve to it; later ones get the SceneGraph id `id~2`, `id~3`.
- `@react-native-firebase/app`'s web fallback finds an empty `[DEFAULT]` app
  (with one development warning, `RNR_FIREBASE_UNAVAILABLE`), and
  `@react-native-firebase/crashlytics` has a native module that records
  nothing, so `getApp()`, `getCrashlytics()` and `log()` work as no-ops. Auth
  and other backend services get no stand-in: a sign-in rejects. The scan's
  `@react-native-firebase/auth` entry uses the modular API (`getAuth`,
  `signInAnonymously`) that version 27 exports.
- A development build whose output is large no longer fails when the largest
  module is one the build made itself (the small module that gives a CommonJS
  library Babel's default import): `@react-native-firebase/auth` failed its
  development build with "Could not resolve roku-default-interop:...".
- A library file with `export` statements and `module.exports = ...`
  (`react-native-quick-crypto`) loads in the esbuild frontend as it does in
  Metro, instead of throwing `module is not defined`.

### Added

- Reanimated and worklets cover more of what other libraries import: `withSpring`,
  `withDecay` (velocity in units per second, `clamp` stops at the bound),
  `useAnimatedReaction`, `useAnimatedProps`, `useAnimatedScrollHandler`,
  `useFrameCallback`, `interpolateColor`, `Extrapolation` and `Extrapolate`,
  `clamp`, `scrollTo`, `ReduceMotion`, `runOnUI`, `scheduleOnUI`,
  `createWorkletRuntime` and the other runtime helpers. `animatedProps` and a
  scroll handler's drag phases reach the component, and `entering`, `exiting` and
  `layout` props are dropped. `react-native-reanimated/package.json` and
  `react-native-worklets/package.json` resolve to the adapters' reviewed version.
  moti, `react-native-reanimated-carousel` and `@gorhom/bottom-sheet` now build.
- Adapters for libraries with no Roku equivalent, so apps that import them run:
  `react-native-webview`, `react-native-youtube-iframe`, `react-native-maps`,
  `react-native-google-cast`, `@shopify/react-native-skia` and
  `react-native-share` draw an empty view with the given style and warn once
  (`C32_PLATFORM_API`); callbacks such as `onLoad` never fire and hooks answer
  not available. [Compatibility](docs/compatibility.md#libraries-with-no-roku-equivalent)
  lists what to use instead.
- A `react-native-pager-view` adapter that draws the current page, with
  `initialPage`, `setPage`, `setPageWithoutAnimation` and `onPageSelected`.
- `LayoutAnimation.configureNext` says once in development that it applies the
  next layout at once.
- Library compatibility for Expo modules and native module shims. An
  `expo-modules-core` adapter (also the names `expo` re-exports) with
  `requireNativeModule` giving each Expo module's answer for a platform without
  the feature instead of throwing, `requireNativeView` drawing children, and the
  errors, `Platform`, shared objects, permission hooks and `uuid`. The packages
  `expo-camera`, `expo-location`, `expo-haptics`, `expo-notifications`,
  `expo-screen-orientation`, `expo-image-picker`, `expo-audio`, `expo-blur`,
  `expo-local-authentication`, `expo-apple-authentication`, `expo-av`,
  `expo-file-system`, `expo-updates`, `expo-auth-session` and `expo-sqlite` now
  build and import, and run their own JavaScript. `expo/devtools` and
  `expo/internal/install-global` are covered.
- Private React Native imports: `binaryToBase64`, `NativeComponentRegistry`,
  `ViewConfigIgnore`, `vendor/emitter/EventEmitter`, `Core/ExceptionsManager`,
  `Core/Devtools/*`, `BatchedBridge`, `Promise`, `PolyfillFunctions` and
  `react-native/package.json` (for Firebase, mmkv, slider, notifee, PostHog,
  Datadog and Sentry), and `Components/TextInput/TextInputState` (for `@expo/ui`):
  `currentlyFocusedInput`, `focusTextInput` and `blurTextInput` act on the
  TextInput whose keyboard dialog is open.
- North-star app gaps closed in code (see `compatibility/north-star/REPORT.md`):
  `expo-router/react-navigation` and `expo-router/unstable-native-tabs` (NativeTabs
  draws Tabs, with one warning for platform-only options); a `react-native-keyevent`
  adapter that delivers Android-style key events from the remote; the
  `ReanimatedSwipeable` and `Swipeable` subpaths of `react-native-gesture-handler`;
  `expo-router` also exports the themes, `useRoute`, `useRoutePath`, `useScrollToTop`
  and the tab primitives. `navigation.dispatch` carries out jump-to and path actions.
- The build takes the `.native` (then `.android`) files of `react-native-drawer-layout`
  and `@react-navigation/drawer`'s `.native` `addCancelListener`, so a React
  Navigation drawer renders and Back closes it. The global platform file order is
  unchanged.
- A `react-native-roku` install now brings `@roku-sdk/tooling`, `@roku-sdk/dev-tools`,
  `@roku-sdk/rsg-ts` and `@expo-google-fonts/inter` as dependencies, and the build uses
  them when the app does not list them, so adding Roku needs no other `package.json` edit.
- Expo Router route discovery skips `__tests__` and `__mocks__` folders, `*.test.*`
  and `*.spec.*` files, `+middleware` and `+native-intent`.
- A `react-native-mmkv` adapter over the device registry, and a
  `react-native-get-random-values` adapter that installs `crypto.getRandomValues`
  from the device's secure random bytes (`uuid` works). `expo-constants` exports
  `ExecutionEnvironment`. `react-native-sound` loads.
- `DeviceStorage.sync`: synchronous reads and writes of the device registry for
  libraries with a synchronous API.

- North-star measurement: `pnpm north-star` clones three open-source TV apps at pinned
  commits, installs them with scripts off, builds them with this package and records the
  gaps in `compatibility/north-star/REPORT.md`; a second script counts the
  Roku-only code a consuming app still carries. The device lab accepts an app outside `examples/`.
- The esbuild build finds a monorepo workspace package's imports in the app's
  `node_modules`, as Metro's `nodeModulesPaths` does.
- A render or startup error on the device now logs its first stack frames.
- Failure policy (Rule 1). A React Native app that uses something a Roku cannot
  do now gets the closest reasonable behavior and one development warning per
  kind instead of an exception; production builds are silent. See
  [failure policy](docs/failure-policy.md), which lists every error code and
  whether it still throws, and [roadmap](docs/roadmap.md).
- A generated inventory of React Native's public surface per minor
  (`compatibility/react-native/<minor>/surface.json`), a status ledger for every
  export, prop and member (`status.json`), `pnpm compat:diff` between two minors
  and a gap report. `pnpm check:rn-surface` (part of `check:fast`) fails on an
  unclassified export; `--strict` will also fail on props and members. See
  `docs/rn-surface.md`. The package ships the ledger of its own React Native
  line (`compatibility/react-native/0.86/status.json`) and no longer the rest of
  `compatibility/`.
- Every export of React Native 0.86 resolves in `react-native-roku/react-native`.
  New adapters: `unstable_batchedUpdates`, `useAnimatedValueXY`,
  `useAnimatedColor` with `Animated.Color` (timing and spring), `TVTextScrollView`
  (D-pad paging, host-tested), `EventEmitter`, `NativeAppEventEmitter`,
  `UTFSequence`, `ReactNativeVersion`, `RootTagContext`, `DeviceInfo`,
  `VirtualizedSectionList`. Accepted no-ops: `LayoutAnimation`, `RefreshControl`
  (and the `refreshControl`, `refreshing` and `onRefresh` props of `ScrollView`,
  `FlatList` and `SectionList`), `experimental_LayoutConformance`, `DevMenu`,
  `DevSettings`, `Systrace`. Android, iOS and internal APIs import without error
  and, when used, do what React Native does on a platform without them and warn
  once (see Changed).
- `react-native-roku audit [app-root] [--paths=...] [--json] [--strict[=unclassified]]`
  reads an app's source and reports the React Native and adapted-library APIs it
  uses (imports, members such as `Animated.Color`, literal JSX props, spreads and
  one-level local barrel re-exports) with their status on a Roku: limits that
  apply to what is used, what to use instead for unsupported APIs, and what is
  not classified yet. See "Will my app work?" in the getting started guide.
- The README opens with a generated status line and a "What works on a Roku"
  block (core API counts, props classified, every adapted library with its
  device-record status), and `docs/compatibility-matrix.md` lists every export
  and library with limits, alternatives, tests and device evidence. `pnpm
compat:docs` writes them and `pnpm check:compat-readme` (part of `check:fast`)
  fails when they are stale.
- Private React Native imports that popular libraries make
  (`react-native/Libraries/Utilities/codegenNativeComponent`,
  `codegenNativeCommands`, `Libraries/ReactNative/requireNativeComponent`,
  `Libraries/Image/resolveAssetSource`, `Libraries/StyleSheet/processColor` and
  `flattenStyle`, `Libraries/Utilities/Platform`, `ViewNativeComponent` and
  `TextNativeComponent`) resolve to the public adapters in both the esbuild and
  Metro builds instead of failing the build.
- Roku acts as an Android-flavoured TV when an app or library has nothing
  Roku-specific, so existing React Native code builds and runs unchanged (see
  "How Roku resolves platform code" in the compatibility contract).
  `Platform.select` falls back from `roku`, `native` and `default` to `android`,
  then `ios`, with one development warning naming the keys. A module with no
  `.roku`, `.native` or plain file uses its `.android` file, then `.ios`, in
  esbuild and Metro builds and inside `node_modules`, with one build warning per
  package; `"platformFallback"` in `roku.config.json` turns it off or sets the
  order, and esbuild now also uses `.native` files when no plain file exists.
  `TurboModuleRegistry.getEnforcing(name)` and `NativeModules.Name` return a
  warning stub for a native module Roku lacks instead of throwing, so a library
  that asks for it at import time loads; `TurboModuleRegistry.get` still
  returns `null`. Expo's `requireNativeModule` still throws.
- Expo Router file-based routes. An app with an `app` (or `src/app`, or the
  `"routes"` folder in `roku.config.json`) and no `src/App.tsx` builds with its
  route files and layouts unchanged: `Stack`, `Tabs`, `Slot`, `Stack.Screen`,
  `Tabs.Screen`, `Link`, `Redirect`, `ExpoRoot`, `useFocusEffect`,
  `useIsFocused`, `useNavigation` and the hooks that were already there work in
  place of throwing `C09_ROUTER_SURFACE`. The build lists the route files
  (preferring `.roku`, `.tv` and `.native` variants) and generates the root in
  place of Expo Router's `require.context` entry. A stack keeps the screens a
  push covers mounted and hidden, and Back on the remote pops it and returns
  focus to the control that had it; tabs keep every tab that was shown, with a
  focusable tab bar. `"entry": "expo-router/entry"` selects the routes
  explicitly. `examples/router-stack` is a complete app. Host tests, an esbuild
  build and a Metro build of the example; not run on a device. See
  [Expo Router](docs/compatibility.md#expo-router).
- In an Expo Router build, `useIsFocused`, `useNavigation`, `useFocusEffect`,
  `useRoute` and `useNavigationState` that the app's own files import from
  `@react-navigation/native` answer from the router, and the rest of the
  package stays the real library; plain React Navigation apps are unchanged.
- Host tests for `@react-navigation/bottom-tabs` (and a stack inside a tab) on
  the `react-native-screens` adapter, which now also accepts the `shouldFreeze`
  and `hasTwoStates` props the library passes.
- Experimental render-thread focus. With `"focusEngine": true` in
  `roku.config.json` (or `focusEngine: true` and `components.FocusRouter` in
  `createRokuHost`), the host receives the remote through the new native
  component `RNRFocusRouter` in place of the SDK `KeyHandler`. JavaScript
  publishes the directional targets of the focused card and the cards near it,
  computed with the rules a key press uses, and the component moves focus and
  writes the early presentation the moment a key arrives, so focus keeps up
  while JavaScript is busy. Keys it has no target for, and keys JavaScript is
  still deciding, go to JavaScript as before. Not yet run on a device.
- Experimental `tvFocusPresentation.presence` (type `TVFocusPresence`): Views
  that are always laid out and whose opacity or visibility follows a
  Pressable's focus, written in the same transaction as the focus move with the
  values the application names.
- Experimental `tvFocusScrollPlan` on `ScrollView` and `FlatList` (type
  `TVFocusScrollTarget`): the application returns the content offset it wants
  when a descendant gains focus, and the focus engine writes each planned
  container's translation in the same transaction as the focus move, for rows
  inside pages too. The `ScrollView` applies the same plan when JavaScript
  follows the move, so its state and committed layout end up where the render
  thread put it.
- Libraries resolve and bundle with no app changes, in both the esbuild and the
  Metro build. A package's `react-native` entry is used first, then `browser`,
  then the ordinary ones (`exports` conditions `react-native`, `browser`,
  `import`/`require`, `default`; fields `react-native`, `browser`, `module`,
  `main`), and a package that lists `browser` before `react-native` still gets
  the React Native file. Object-form `browser` and `react-native` maps (path
  swaps, `false` for an empty module) apply in esbuild as they do in Metro.
  axios, socket.io-client, react-native-qrcode-svg, @nozbe/watermelondb,
  @legendapp/list, @gluestack-ui/themed and tamagui now build. See
  [packages and Node modules](docs/compatibility.md#packages-node-modules-and-fonts).
- A Node module that a library still reaches no longer fails the build. An
  installed package of that name wins; `events`, `util`, `assert`, `path` and
  `url` have small bundled versions; every other one (`fs`, `http`, `https`,
  `stream`, `zlib`, `crypto`, `buffer`...) is an empty module that warns once in
  development (`C40_NODE_BUILTIN`) when used. `react-dom`, which libraries import
  for `flushSync`, gets a small stand-in.
- `.js` files can contain JSX, and files with a `@flow` pragma have their types
  stripped with Babel's Flow parser (no new dependency; results are kept in the
  build cache). react-native-vector-icons, react-native-toast-message, nativewind,
  @react-native-community/datetimepicker, @react-native-masked-view/masked-view,
  react-native-super-grid and react-native-fs now build.
- `.ttf` and `.otf` files can be imported in both builds. The icon fonts that the
  bundled sets of @expo/vector-icons and react-native-vector-icons draw with are
  packaged automatically as `roku.config.json` fonts (a font you name yourself
  wins), so Ionicons, MaterialIcons, FontAwesome and the other single-font sets
  draw their glyphs.

### Changed

- Unsupported cosmetic features no longer throw; they do the closest reasonable
  thing and warn once per kind in development (silent in production). This is
  Rule 1 of the new [failure policy](docs/failure-policy.md), which lists every
  error code and whether it still throws. The error codes are unchanged and now
  appear in the warning. Images draw without `transition`, with a centered
  `contentPosition`, with `cover` for an unknown fit and without source
  `headers`. Rounded corners are square, and rounded clips and gradients fall
  back (a flat average color), on a device without the OS 16 OpenGL Effect.
  Unsupported or malformed `transform` operations are skipped; letter spacing
  that cannot be drawn leaves the line whole; justified text aligns left;
  unknown `ellipsizeMode`, `textTransform`, `numberOfLines`, font weight, font
  style and `fontVariant` values use their React Native defaults; a
  `fontFamily` the build did not package, and `expo-font` `loadAsync` and
  `useFonts`, use the default font. Negative scroll offsets go to the start,
  `inverted` lists draw in normal order, `initialScrollIndex` without
  `getItemLayout` starts at the top, `ActivityIndicator` sizes are clamped,
  nested `Text` `onPress`, `className` without interop, `setNativeProps` styles
  Roku does not bind and unknown `BackHandler`, `Keyboard` and `Linking` events
  are ignored, and `fetch` with `credentials: "include"` goes out without
  cookies. SVG shapes and paint Roku cannot draw are left out or approximated,
  and `FlashList` `masonry` draws a grid. `Linking.openSettings`,
  `openAppLanguageSettings`, `BackHandler.exitApp`, accessibility calls Roku
  cannot perform and picture in picture resolve and do nothing, `Share.share`
  resolves `dismissedAction`, `openBrowserAsync` resolves `cancel`, and invalid
  colors draw transparent. `Dimensions.get` before a root mounts gives the last
  mounted size, or 1920x1080, instead of throwing. Still throwing: invalid
  arguments React Native also rejects, disposed objects, a missing router
  provider, corrupt assets, and security, storage and playback cases.
- Android, iOS and internal APIs no longer throw `C32_PLATFORM_API`. They
  return what React Native returns on a platform without them, draw their
  children or nothing, and warn once: `PermissionsAndroid.check` resolves
  `false` and `request` resolves `"denied"`; `ToastAndroid`, `ActionSheetIOS`,
  `Settings`, `Clipboard` and `PushNotificationIOS` do nothing or answer empty;
  `TouchableNativeFeedback` acts as `TouchableOpacity`; `DrawerLayoutAndroid`
  draws its children; `codegenNativeComponent`, `requireNativeComponent` and
  `NativeComponentRegistry` give a component that draws its children. The
  status ledger and registry move these from unsupported to partial or no-op.
  `Networking.sendRequest`, `usePressability` and two internal virtual-list
  APIs still throw.
- Rebuilds skip work whose inputs did not change. The Roku SDK's per-file
  Babel compilation, Metro's transformed modules and `lowerBlockScoping` read
  and write content-addressed caches in the project's
  `node_modules/.cache/react-native-roku` (limited to 768 MB each; turn off
  with `RNR_BUILD_CACHE=off`). The Roku Metro transformer's cache key follows
  the transformer's own code and data instead of every file in the package, so
  an edit to the package no longer discards every cached module.
  `auditCompatibility` accepts an optional `cache` for per-file findings. A
  build with caches produces the same files as one without.
- Versioning moves to React Native-matched versions (see Versioning above). The
  release tooling accepts `0.<React Native minor>.<patch>` versions: a
  prerelease publishes under `next`, and `pnpm release:check` also lists the
  line's `rn-0.<minor>` dist-tag, which the owner adds with `npm dist-tag add`
  after approving the staged version. `pnpm release:stable` checks that the
  version's minor is the React Native minor in `compatibility/registry.json`.

### Fixed

- Focus is found again at once when a screen replaces the one that had it, and
  keys pressed meanwhile are kept. Recovery of lost focus no longer waits for
  every commit that is still preparing text bitmaps (it waited a frame at most
  after the commit that lost focus, and did not wait at all once nothing else
  was pending), and an application's focus request that waits for its commit
  holds directional keys behind it, as a sent request does, instead of letting
  them move focus on the screen that is leaving. Those keys replay from the
  control the request focuses. A control with `hasTVPreferredFocus` asks for
  focus when it mounts and is focused when its commit is applied, not after
  every later commit as well.
- A `display: "none"` subtree is hidden like a covered native screen: it stays
  mounted and costs nothing. Hiding it writes only its root's `visible`; its
  descendants keep their native nodes, fields and text bitmaps, and are not
  laid out, planned or drawn again while the root is hidden and nothing inside
  has changed. Showing it again with nothing changed and the same geometry
  writes nothing to any descendant and draws no bitmap. Changes made while it
  was hidden (data, new or removed views, a new size) are applied when it is
  shown, and the result equals a fresh render. This also applies to inactive
  `react-native-screens` screens and to `ScreenStack`, so React Navigation
  stacks keep the screens under the top one cheaply when their elements are
  memoized. A covered screen gets no `onLayout`: it is not told that it
  collapsed, and when shown it reports only a rectangle that differs from the
  last one it published.
- A `display: "none"` subtree that is shown again unchanged is not laid out
  again. While it is hidden, Yoga keeps its nodes and their results (its root's
  children leave Yoga, so Yoga does not zero them), and showing it writes the
  root's display and solves from there; no descendant is written, measured,
  planned or drawn. The same holds for any large subtree that did not change in
  a commit that changed something else (a sibling page removed, another screen
  shown): it is applied from the last plan instead of being planned again, so
  the cost follows what changed, not the size of the tree. If the root's size,
  place or inherited state came out differently, or Yoga had nothing to keep,
  the pass is made again without the kept plan and equals a fresh render.
- A text bitmap or mask that stopped showing no longer sends `null` for its
  `uri`, `loadDisplayMode`, `maskUri`, `maskSize`, `maskOffset` or `text`,
  which the device rejects as `Transaction error TypeMismatch ... propName=uri`;
  they are cleared to their typed defaults.
- Rounded clipping inside rounded clipping (a View with `overflow: "hidden"`
  and a border radius inside another one, like an avatar in a rounded card).
  A Roku places the mask of a `MaskGroup` nested in another one from the
  outermost one's origin, not its own, so the inner mask landed as far up
  and left as the inner View sits inside the outer one: its content was
  unclipped at three corners and cut away at the fourth, showing what was
  behind. Nested masks are now placed in the outermost mask's space, for
  composed and corner masks, and move with a scroll between the two. Seen
  and fixed on a Roku Ultra (OS 16). The canvas preview now places nested
  masks the way a Roku does. A nested mask rotated relative to the outer one
  stays in its own space. The focus engine's render-thread scroll writes the
  nested masks inside a moving row in the same transaction as the row, and
  JavaScript restores them with the row when it limits that scroll.
- The focus router no longer leaves the app without a remote: when the focused
  node's subtree is replaced (a render error view, its Reload) or focus falls
  to the Scene, it takes focus back, unless a dialog (the keyboard) has it, and
  the next direction key reaches JavaScript, which recovers a control.
- The focus router starts afresh when the app is reloaded inside the same host.
  Each JavaScript session names itself in every table and the router resets its
  table and counters when the session changes, so the reloaded app's counters,
  which restart, never meet the old session's. A key routed for another session
  is only a key.
- Letter-spaced text that contains a character the tracked raster cannot place
  one by one (an emoji, CJK, Arabic) no longer fails the screen with
  `C04_TRACKED_SCRIPT`. That line is drawn whole, with native shaping and no
  tracking, at the width and position the tracked layout measured. Lines of the
  same text that can be tracked still are. Tracking that would reverse a
  glyph's advance still fails with `C04_LETTER_SPACING`.
- A default import of a CommonJS library that Babel or TypeScript compiled
  (`exports.__esModule`, `exports.default`) is the library's default export in
  the esbuild build, as it is in Metro, in an app whose `package.json` has
  `"type": "module"` (the starter's). Before, `posthog-react-native` built and
  then failed with `default is not a constructor`.
- `promise/setimmediate/done`, `finally`, `es6-extensions` and
  `rejection-tracking`, which Sentry and React Native Firebase Crashlytics
  import, resolve to small stand-ins over the native Promise when the app has no
  `promise` package (`done` is added to `Promise.prototype`; rejection tracking
  does nothing and says so once in development). An installed package still wins.
- The API inventory (`compatibility/registry.json`) no longer records
  TypeScript's symbol ids (`__@iterator@213` is `__@iterator`), which changed with
  unrelated edits and failed `check:compatibility` after merges.

### Performance

- A render that gives an element the values it already has costs nothing, whatever
  the application memoizes. A parent that renders again builds new style
  objects and inline callbacks for every child; an element whose style (read
  by value, as it was when it was accepted), fields and event names are the
  same is not a change: it is not stamped, laid out, planned or written, and a
  commit in which nothing changed does no layout or native work at all. The
  element keeps the new handlers, and focus and layout callbacks run the latest
  render's. This also keeps subtrees clean for the kept-subtree cases above,
  so a screen that React re-renders without changing is still kept. A change
  of metrics or fonts that no render made is found by `refreshNative()`, not
  by a render that changes nothing.
- A commit that arrives while the one before it is waiting for its text bitmaps
  is planned from what both changed instead of in full.
- A hidden screen that changed in the commit that hid it keeps its (hidden)
  plan from then on, not only a screen that did not change.
- A commit that only added or removed elements below elements that stay (a row
  mounted into a page, a card into a lane, an image whose source changed, a
  border that appeared) is planned from the path to what changed and its
  siblings, and written as the nodes that came and went. Every clean subtree
  keeps its Yoga results and its plan and moves with what is around it; only
  what is new, what moved or changed size and the path above them is planned.
  A screen shown or hidden in the same commit (opening a title, going back) is
  kept as it was while the rest plans from what changed. A commit that moves or
  reorders existing elements, changes a `zIndex`, shows or hides a screen that
  changed, or whose retained parts came out another size, still plans in full.
  A text or style change that resizes or moves a container is planned the same
  way, as it already was for a leaf.
- New counters make the planning visible: `sceneCommitStatistics` and the
  `paintEdits` and `structuralEdits` counts of `fieldPlanStatistics`.
- A small update to a screen with letter-spaced or shadowed text, rounded
  images or rounded clipping now plans and applies only the nodes that
  changed. Such a screen never kept its committed walk (every pass was
  `full`, reason `no-committed-walk`), so each commit planned every node and
  applied the whole tree, about 0.6 to 0.8 s on a Roku Ultra with a real
  catalog even when React changed ten nodes. The walk is now kept across text
  bitmaps (their leases are carried over per node), masks, decorations and
  mixed-style text. A change to a bitmap's text is measured and drawn again
  for that node alone, and a directional focus move can be presented early on
  these screens. Trees with accessibility relations or a modal, structural
  commits and changes to mixed-style text are still planned in full. A
  host benchmark of a 300-node and a 1,200-node screen (fake fonts) spends
  the same 1.3 ms of JavaScript on a focus move at both sizes; a full pass
  took 2.4 and 6.0 ms.

### Tooling and process

- The device lab can share one lock with other tools that drive the same Roku.
  `RNR_DEVICE_LOCK=FILE` (or a path in `$ROKU_LEASE_DIR/external-lock`) makes
  `lab:device`, `test:device-smoke` and `benchmarks/navigation/lab.mjs` wait for an OS
  file lock (`lockf` or `flock`) on that file and hold it while they run, so a job that
  takes the same file, and the lab, exclude each other whichever starts first; a
  parent that already holds it sets `RNR_DEVICE_LOCK_HELD`. Without a configured lock
  nothing changes. The per-device lease is unchanged. Tests in `build/device-lock.test.mjs`.
- Module device records for 1.0.0-rc.5: the adapter tour, built from the
  released rc.5 archive, passed all 26 checks on a Roku Ultra, so 26 modules
  in `compatibility/registry.json` point at
  `compatibility/device-records/1.0.0-rc.5.json`, NetInfo among them.
- `examples/tv-reference`, a realistic offline app, and a device lab on it
  (`pnpm lab:dev`, `pnpm lab:device`, `scripts/lab`, `scripts/lib/deviceSession.mjs`)
  with the loops written up in `docs/dev-loop.md`.
- `pnpm scan:libraries` (`docs/library-scan.md`, `scripts/library-scan*.mjs`,
  the library list in `compatibility/library-scan/`): a repeatable scan of
  popular React Native libraries that packs a checkout, builds each library for
  Roku and reports which import and bundle, which adapters they rely on and
  which adapter exports or package entries the build cannot take. The scan data
  stays out of the npm package. The recorded result is of an earlier commit
  (c92afe6), not this version.
- The library scan now also loads and renders each library's app: after a
  library builds, its frontend build output runs on the host test runtime
  (a recording scene graph, in a restricted Node process) and the result is
  `render: ok | throws | timeout | skipped`, with the number of distinct
  development degradation warnings. Libraries carry a TV weight and a
  phone-only flag, and the report opens with a weighted score and plain
  counts. An import-time native module or view call that the scanned runtime
  stubs is a degraded build, not a failure. `--bundler=metro --top=30` scans
  the most downloaded libraries through Metro. See `docs/library-scan.md`.
- The library scan's render step gives the harness the bitmap and device-services
  ports a Roku host has (so react-native-svg, qrcode-svg and mmkv are judged on
  their own code), the scan recognises Expo's `requireNativeModule` and Nitro's
  `createHybridObject` as stubbed when the runtime's adapters answer them, and the
  scan apps for nativewind, react-native-iap, React Native Firebase, Datadog and
  react-native-purchases follow each pinned version's documentation.
- `docs/roku-certification.md`, an audit of Roku's channel certification
  criteria against what rnr does for an app, and `scripts/certify-check.mjs
CHANNEL.zip`, a static check of a built channel ZIP (manifest, images, package
  size, a few strings in the code) that names the criterion behind each finding.

## [1.0.0-rc.5] - 2026-11-30

### Performance

- A small update to a text-heavy screen lays out only what changed. Yoga 2
  compares a margined text's previous available size (margin included) with
  the new size minus the margin, so its cache always missed and the whole
  tree was laid out again; only text with a margin is now measured again. On
  a Roku Ultra, the layout after a large app's settings screen first changes takes
  415 ms instead of 2,983 ms.
- Layout runs on a Yoga build with its float-bit helper calls inlined
  (`src/layout/yogaAssembly.inlined.mjs`, generated by
  `scripts/derive-yoga.mjs` from the unchanged vendored build). Roku's
  interpreter pays heavily for each call, and a fresh layout of a 323-node
  screen made about 440,000 of them. The first layout of a 1,500-module test
  app takes 809 ms instead of 903 ms on a Roku Ultra. A test lays out 600
  random trees with both builds and requires the same result for every value.
- `bundler: "metro"` builds turn on Metro's inline requires unless the app's
  Metro configuration sets `transform.inlineRequires`, and warn when it is
  `false` (Expo's default). Modules then run when first used; one large app started
  about 5 s sooner with them.

### Added

- `roku.config.json` `"modules"` maps a package import to a file in the app,
  for a library with Android or iOS code and no adapter here, in both the
  esbuild and the Metro builds.
- Module device records. A module in `compatibility/registry.json` can point
  at a record in `compatibility/device-records/` instead of `"pending"`. The
  record names a release, its commit and archive, and the result of each
  check a device journey ran on a build of that archive.
  `pnpm release:device-record` writes it, and `check:compatibility` validates
  it. Nineteen modules have a 1.0.0-rc.4 record from the adapter tour,
  among them Reanimated, worklets, expo-image, SVG and both gradient
  libraries (their pixels are checked in a screenshot).
- An `expo-font` adapter. Roku channels package fonts at build time, so
  `useFonts` and `loadAsync` report fonts listed in `roku.config.json` as
  loaded, and fail with the `fonts.assets` change for any other name instead
  of leaving an app waiting on a font that never arrives. Before, importing
  `expo-font` failed on its native module. The build also warns about a
  literal `useFonts` or `loadAsync` name that `roku.config.json` does not
  package, with the `fonts.assets` line to add.
- An `expo-splash-screen` adapter, and Expo Router's `SplashScreen` no longer
  rejects: `preventAutoHideAsync` holds Roku's `AppLaunchComplete` beacon
  past the first screen until `hideAsync` or `hide`, so Roku records the
  launch as complete when the app is ready. The console warns if it is still
  held 15 s after the first screen. On a Roku Ultra, releasing the splash 2 s
  after the first screen moved `AppLaunchComplete` 2 s later. A beacon
  released over a still screen is followed by a render pass, which Roku needs
  to complete it.
- An `expo-asset` adapter: assets are packaged with the channel, so
  `Asset.fromModule`, `loadAsync` and `useAssets` resolve imported files to
  their packaged addresses, already downloaded.
- A `@shopify/flash-list` adapter. FlashList 2 refuses to start without React
  Native's new architecture, so apps using it failed on Roku; they now get
  FlashList's API drawn with the windowed FlatList, including `scrollToIndex`
  to rows not yet measured. Masonry layouts throw.
- `expo-keep-awake` and `expo-web-browser` adapters, so apps that import them
  run. Keep awake succeeds without effect (`isAvailableAsync` is false: Roku
  suspends the screen saver only during video), and opening a web page or an
  auth session rejects with `C21_WEB_BROWSER` and what to do instead.
- Getting started explains how to start a large app fast: load the screens a
  viewer does not see first with `React.lazy`. In a 1,500-module test app this
  brought `AppLaunchComplete` from 4.56 s down to 4.08 s.

### Changed

- `engines` asks for Node 24.18.1 or later and no longer pins a package
  manager.
- The README starts with adding Roku to an existing React Native app.
- The duplicate `nativeID` error (`C03_VIEW_ID`) names the prop. The
  `C03_NATIVE_MODULE` and `C03_NATIVE_COMPONENT` errors say how to give Roku
  its own version of the library.

### Fixes

- Back returns focus to the control that opened a screen even after the
  viewer browsed many controls above it. Focus recovery remembered only the
  last 16 controls that had focus, so after scrolling a grid on one screen and
  browsing the next, the first screen's opener was forgotten and focus went to
  its top-left control. The history now keeps the opener of each covered screen
  or modal, forgetting unmounted and other controls first. A test pushes 30
  React Navigation screens, browses each and goes back, checking every opener,
  and a device journey that browses 29 cards across three screens passes on a
  Roku Ultra where rc.4 sent focus to the first card.
- `NetInfo.fetch()` and `refresh()` called while the app mounts wait for the
  device's first network report (at most 5 seconds), and a listener's first
  call is the device's state. Before, they gave `isConnected: null` on a
  connected Roku, as Android and iOS never do.

### Tooling and process

- New device journeys, run by `benchmarks/compare.mjs`:
  - a text-dense settings screen held to time budgets;
  - an adapter tour that checks 20 library adapters, three of them by
    screenshot pixels;
  - typing into a `TextInput` through Roku's keyboard dialog;
  - browsing a stack of screens and going back (focus returns to each opener),
    and a soak that pushes and pops 1,200 screens with flat memory;
  - a generated 1,500-module app, eager and with `React.lazy` screens.
- A renderer test opens every screen of the 1,500-module app on the host and
  checks that unmounting leaves nothing behind.
- The device client (`build/device.mjs`) accepts Backspace and `Lit_` with one
  character, for typing into keyboard dialogs, and repeats a query once when
  the Roku closed its connection (key presses and installs are not repeated).
- `benchmarks/startup.mjs` stops when an install does not take, instead of
  timing the channel that was still installed; the device smoke test starts
  over Home's preview video; `benchmarks/compare.mjs` names gate runs by gate.
- `benchmarks/startup.mjs` takes `--budget=label:MS`. The comparison
  cold-starts both large apps and fails when either one's median from `Main`
  to host ready exceeds its budget (5.5 s and 4.8 s).

## [1.0.0-rc.4] - 2026-11-29

### Performance

- The channel's JavaScript is built as a classic script instead of one IIFE.
  Hermes on Roku compiles each function on its first call and copies the
  bindings of every enclosing function when it does; inside the IIFE those
  were the whole program's top-level bindings, about 5 ms per module. Each
  module now loads in 0–1 ms. On a Roku Ultra, a large app's fixture build reaches
  `AppLaunchComplete` in 10.3 s instead of 24.8 s. `rk build` and `rk dev`
  get this through `rokuSdkPipeline()`, which generated projects and
  `createRokuSdkConfiguration` include; a custom `roku-config.ts` that builds
  its own configuration should add it. The build refuses an entry that
  exports values or uses `import.meta` or top-level `await`, which a classic
  script cannot run.
- The English Intl runtime starts about 3 s sooner on a Roku: time zones are
  decoded the first time a formatter reads them rather than all 247 at load,
  and `configureIntlTimeZone` validates the zone without building a
  formatter, which parsed every English date pattern (2.5 s).

### Fixes

- Mixed-style text (nested `Text` with different styles) is drawn inside its
  box. Roku's `MultiStyleLabel` took the line's ascent from its large system
  font, so such text drew about 14 px low, and a line that measured exactly
  its width could show only "…". Each line now names its tallest style as
  the `default` drawing style and gets one spare pixel per run.
- Square-cornered borders whose adjacent sides differ in colour are mitred
  at the corners, so CSS triangles (a zero-size View with one coloured
  border) draw as triangles instead of rectangles.
- A long line of shadowed text keeps its tail. The raster draws it with the
  bitmap font at about twice the measured size, where hinted advances run
  about 5% wider, so the line overflowed its width and was cut mid-word. Each
  line now carries its measured width, and the native raster draws the text
  at the largest smaller size where every line fits (at least 85%), with its
  baselines in place.
- `installWebRuntime` replaces and restores a global that is writable but
  not configurable (a classic script's top-level function) by assignment.

## [1.0.0-rc.3] - 2026-11-29

### Performance

- Text with `letterSpacing` or a text shadow is drawn, shadowed and encoded
  on the device. Before, each such text crossed to JavaScript as RGBA (up to
  2 MB), was coloured, blurred and encoded as a PNG there, and crossed back;
  in Hermes on a Roku that cost seconds per text, 24 s for one large shadowed
  title. A new native `draw` operation of the text raster (protocol 3) takes
  1–64 runs, each with its font, colour and optional shadow, draws them into
  one bitmap and writes the PNG. Shadows are blurred natively with bilinear
  halvings and doublings that approximate the previous Gaussian. On a Roku
  Ultra, a large app's fixture build opens its first detail page in 2.8 s instead
  of 37 s and reaches `AppLaunchComplete` in 33 s instead of 66 s; its
  screens match the previous rendering. The canvas preview keeps drawing
  from masks.
- Rebuild the channel after upgrading: the native helper and the JavaScript
  must speak the same raster protocol, and a stale channel fails with
  `C04_RASTER_PROTOCOL`.

### Tooling and process

- The settings fixture also has a shadowed line, and the settings journey
  waits for its raster Poster, so the release device checks cover native
  shadows.

## [1.0.0-rc.2] - 2026-11-29

### Fixes

- An app whose first screen has text with `letterSpacing` or a text shadow
  starts. That text is drawn by the device's text raster, which read each mask
  back through a BrightScript regex: on a Roku Ultra (Roku OS 16.0.4) one
  764×58 mask took 74 s, past the 20 s request deadline, so startup failed with
  `C04_RASTER_TIMEOUT` and the screen stayed blank. The raster now returns the
  bitmap's RGBA bytes with native calls (3–6 ms for masks up to 365,632 bytes).
  A large TV app, whose typography is letter-spaced, did not start on a Roku
  with 0.3.0-alpha.0 or 1.0.0-rc.1 and does now.

### Tooling and process

- The settings fixture has a wide letter-spaced line, and the settings journey
  waits for its raster Poster, so the release device checks draw text through
  the raster. The 1.0.0-rc.1 archive fails this journey at its first state.
- `release.yml` uploads each attempt's artifact under its own name and verifies
  a download of that upload by its immutable ID and SHA-256, and a failed job
  prints the end of each failed lane's log. The browser harness gives Chromium
  a short private `TMPDIR` on Linux and reports why it failed to start. Both
  were found while publishing the 0.2.0 previews.

## [1.0.0-rc.1] - 2026-11-29

### Highlights

Measured on a Roku Ultra 4850X (firmware 16.0.4, 1080p UI, SDK 2.19.1); the
sections below give each change in full.

- An existing react-native-tvos app runs with its imports unchanged:
  `react-native-roku add`, then build. React Navigation, `react-native-video`,
  `expo-video`, NetInfo, `react-native-device-info`, `react-native-localize`,
  `react-native-config`, `react-native-linear-gradient`,
  `react-native-fast-image` and the Expo device modules resolve to adapters on
  Roku's own nodes (28 libraries in the registry), and a bundled library with
  Android or iOS code and no adapter gets a warning naming it.
- Remote focus behaves as on tvOS and Android TV: an app that asks for no focus
  starts focused, and closing a screen returns focus to the control that
  opened it.
- A focus key lights the new card in the first screen update. On the 24-card
  shelf that update went from about 34 ms to about 6.4 ms (Solid: 5.1 ms), and
  with `tvFocusPresentation` the title arrives with it: 7.1 ms for a one-line
  title, 9.0 ms for a title that wraps to three lines and 11.6 ms for a move
  that scrolls the list (Solid on the same screen: 8.7, 16.2 and 13.8 ms).
- On the independent holdout screen (a FlatList of image rows, no opt-in), a
  focus move's complete state arrives at a median of 8 to 10 ms per launch
  instead of 27 to 33 ms, because the highlight and the scroll now commit
  before React renders. Its slowest move, which mounts new rows, is about 3 ms
  later than before (about 159 ms).
- The time from key-down to the completed swap after a move's last native
  update fell from 42.8 to 34.0 ms (median) on the 24-card shelf, and from
  120.4 to 30.3 ms (median) and 256.1 to 156.9 ms (p95) on the 48-row image
  catalog, measured from the start of the climb (0.3.0-alpha.0 plus the fixes
  below). Solid measured 5.1 and 13.0 ms. Parity with Solid was not reached.
- Rapid directions are no longer dropped while a slow render is in progress
  (0.3.0-alpha.0 lost two of nine rapid Downs on the 72-card catalog).
- The persistent layout tree matches a fresh tree in three cases where it
  differed, and a channel stops its native tasks when it closes.
- `tvFocusPresentation` is a stable `Pressable` prop with a
  [guide](docs/tv-focus-performance.md); `unstable_tvFocusPresentation` is
  deprecated. See [upgrading](docs/upgrading.md) for behaviour changes.
- Fast without hand-tuning: the React Compiler runs on app source by default
  (a plain 24-card screen finished its focus moves in 33.7 ms instead of
  44.1 ms), and a highlight that changes `opacity` or a `scale` transform is
  drawn early too (7.2 ms instead of 41.5 ms). Development builds name the
  style property that keeps a card from being drawn early.
- Back on the root screen and `BackHandler.exitApp()` close the app; before,
  neither did.
- Cold start is about 4.6 s shorter. Production builds are minified and every
  device build lowers `let` and `const`, which Roku's JavaScript engine gives
  function scope (the starter's time from `Main` to host ready fell from 7.3 s
  to 5.1 s). Layout then moved from the 2018 nbind build of Yoga, which was
  over a third of the bundle, to a vendored Yoga 2.0.1 asm.js build: `Main`
  to host ready fell again to 2.5 s, Roku's `AppLaunchComplete` measure from
  5.4 s to 2.8 s (medians of 12 launches of the release candidate), and the
  layout engine's memory reservation from 128 MiB to 16 MiB.
- Long use holds up on the release candidate: 120 sessions in a row of cold
  launch, navigation and Back to exit closed cleanly (none frozen, gone 0.3 s
  after Back), and 600 rounds of catalog navigation (14,400 keys) kept memory
  at 69 MiB from round 40 on, where the previous candidate grew to 218 MiB. See
  the [release candidate record](https://github.com/react-native-roku/react-native-roku/blob/HEAD/benchmarks/navigation/results/2026-11-29-release-candidate/README.md).
- `react-native-roku run` builds, sideloads, launches and confirms the app
  (including its React host) on a Roku; the host signals Roku's
  `AppLaunchComplete` beacon; instant resume is opt-in because Home during
  startup broke an instant-resume app on return.

### Added

- `react-native-gesture-handler` provides its drop-in `ScrollView`, `FlatList`,
  `Switch`, `TextInput` and Touchables, `createNativeWrapper`, and a `Swipeable`
  and `DrawerLayout` that never open. `Animated` interpolations and arithmetic
  nodes take `addListener`.
- Importing a subpath of an adapted package (`react-native-screens/native-stack`,
  `expo/fetch`) stops the build with a message naming the package instead of
  failing inside its native code.
- `expo-video` works: `useVideoPlayer`, `VideoView` and the player's methods
  and events play through Roku's Video node, with `useEvent` and
  `useEventListener` from a small `expo` module. A source Roku cannot play,
  including each one given to `replace()`, sets the status to `error`. Checked
  on a Roku Ultra.
- `expo-device`, `expo-application` and `expo-localization` report the Roku,
  the channel and the locale, for Expo apps.
- `import Config from "react-native-config"` works: the Roku build reads the
  app's `.env` (or `ENVFILE`) when it bundles, as the library does elsewhere.
- `react-native-localize` reports the Roku's locale, country and time zone,
  so i18n setups built on it pick the right language.
- `react-native-device-info` works: the model, Roku OS version, the channel's
  version, title and ID, and Roku's per-channel device ID for `getUniqueId`,
  read once on first use; facts a TV does not have answer as the library does
  where they are missing.
- Focus recovery, as on tvOS and Android TV: an app that asks for no focus
  starts with its top-left control focused, and when the focused control is
  unmounted, hidden or disabled, focus goes back to the most recent control
  that was covered since it had focus and is usable again (the opener, after a
  screen or modal closes), else the top-left one. A control that stayed on
  screen, such as a tab bar, does not take focus from a pushed screen. A React
  Navigation app with no focus code keeps focus across screens and returns it
  to the opener on Back. `hasTVPreferredFocus` and `requestTVFocus()` still
  decide first, and focus taken by Roku's keyboard dialog is left alone.
- Text whose `fontFamily` is a system name the app does not declare
  (`System`, `system-ui`, `sans-serif` and Android's `sans-serif-medium`,
  `-light`, `-thin`, `-black` and `-condensed`) draws in the app's default
  family; the suffixed names choose their weight when the style sets none.
  React Navigation's default theme uses these names, so its tab bar and headers
  failed to render before.
- `react-native-linear-gradient` and `react-native-fast-image` (and
  `@d11/react-native-fast-image`) imports work on Roku, through the native
  gradient and Image's Poster.
- `build` and `run` warn about bundled libraries with Android or iOS code that
  Roku cannot load, naming the importing file and a Roku alternative for
  well-known ones; a bundler failure inside such a library is explained the same
  way instead of only showing the syntax error.
- `@react-native-community/netinfo` works: `useNetInfo`, `addEventListener`,
  `fetch` and `refresh` report `wifi`, `ethernet` or `none`, whether the Roku
  is connected, and Roku's own internet check, and update when the link
  changes. The check runs after startup, so it does not delay the first screen.
- Apps that play video with `react-native-video` keep their code: the Roku
  build plays `<Video>` through Roku's Video node, with `source` (format from
  `source.type` or the address), `paused`, `muted`, `repeat`, `poster`,
  `renderLoader`, `selectedAudioTrack`, the ref's `seek`, `pause`, `resume` and
  `getCurrentPosition`, and the usual events in react-native-video's shapes.
  An address Roku cannot play, DRM, a `file://` address or an invalid request
  header reports `onError` instead of stopping the screen, and a new `source`
  that changes only fields Roku ignores (such as `metadata`) keeps playing
  without loading again; props Roku cannot honour warn once in development.
  Checked on a Roku Ultra with HLS and MP4.
- React Navigation 7 runs on Roku: `@react-navigation/native` with the native
  stack, the JavaScript stack and bottom tabs. Remote Back pops the stack
  (the Roku build now takes React Navigation's React Native Back, title and
  link files; the portable ones never listened for Back and read `document`),
  and a screen below the top one is hidden and out of remote focus. New
  adapters for `react-native-screens` (`./screens`) and
  `react-native-gesture-handler` (`./gesture-handler`) let an app that imports
  them build; native transitions, native headers and touch gestures do not
  exist on a Roku. `TextInput.State` (`currentlyFocusedInput`,
  `focusTextInput`, `blurTextInput`) exists, which the JavaScript stack needs.
  A native-stack app ran on a Roku Ultra; the JavaScript stack and tabs on the
  host only. See [compatibility](docs/compatibility.md#react-navigation).
- `Image` works with code written for react-native-tvos. `Image.getSize`,
  `getSizeWithHeaders`, `prefetch` and `resolveAssetSource` now do their job
  (the first three load the image on the device through a hidden Poster and
  report real results; headers are refused with `C08_IMAGE_HEADERS`),
  `queryCache` answers `{}`, and `src`, `width`, `height`, `alt`,
  `defaultSource`, `loadingIndicatorSource`, `tintColor` (as the Poster's
  `blendColor`) and list sources work. `blurRadius`, `resizeMode="repeat"`,
  `onProgress`, `fadeDuration`, `crossOrigin` and similar props are accepted
  and have no effect instead of throwing. On-device behavior is not measured.
- `Switch` is a focusable control (`value`, `onValueChange`, `onChange`,
  `trackColor`, `thumbColor`, `disabled`) instead of a placeholder that throws.
- `SectionList` (sections, headers, footers, separators, `scrollToLocation`) is
  built on `FlatList`; section headers do not stick.
- `VirtualizedList` works (`data`, `getItem`, `getItemCount`, `renderItem`,
  `keyExtractor`) on top of `FlatList` instead of throwing when rendered.
- `FlatList` supports `onEndReached`, `onEndReachedThreshold`, `onStartReached` and
  `onStartReachedThreshold`, including for horizontal lists, `numColumns` and
  scrolls caused by focus, so paginated catalogs load more data.
- `Animated.spring`, `decay`, `loop`, `delay`, `stagger` and `ValueXY` work
  instead of throwing, `interpolate` accepts angle, unit and color output
  ranges, and `Easing` gains `back`, `bounce`, `elastic`, `sin`, `circle`,
  `exp`, `poly`, `step0` and `step1`. `Animated.timing` now lasts 500 ms by
  default, uses React Native's ease-in-out curve and honors `delay`.
- A held remote key reports react-native-tvos's long-press events
  (`longSelect`, `longUp`, …) once it starts repeating, and `Keyboard` accepts
  every React Native keyboard event (`keyboardDidShow` and `keyboardDidHide`
  fire; the Will events never do, as on Android).
- An editable `TextInput` takes remote focus and opens the keyboard on Select,
  `autoFocus` focuses it on mount, and `onChange` fires with `onChangeText`.
  Before, an app had to open the keyboard through the input's ref.
- `react-native-roku run --watch` builds, sideloads and launches the app again
  after each saved change.
- `react-native-roku devices` lists the Rokus on the network and whether
  developer mode is on, and `run` in a terminal uses the one Roku in developer
  mode when no address is configured.
- `react-native-roku add` adds Roku to an existing React Native or
  react-native-tvos app in place (`roku.config.json`, packages, `roku:*`
  scripts, ignored build output) and prints the next steps for the app's own
  package manager. `doctor` passes npm, Yarn and Bun projects.
- A ScrollView, and so a FlatList, scrolls a focused descendant into view, as
  React Native does on Android TV and tvOS. Apps that place the scroll
  themselves keep doing so (see the compatibility notes).
- An uncaught render or native error shows an error screen with a Reload
  button instead of a blank screen (the message in development builds, the
  error code in production). A render error during startup no longer throws
  out of `mountApplication` unless it is given `errorScreen: false`.
- `TVFocusGuideView` with `destinations`, `autoFocus`, `trapFocus*` and
  `setDestinations`, as in react-native-tvos.
- A Modal returns focus to the control that opened it when it closes, and text
  asking for a weight or italic the font configuration lacks draws with the
  nearest real face instead of failing.
- Small React Native APIs so ordinary app code runs unmodified:
  `StatusBar`, `KeyboardAvoidingView`, `Button`, `Alert` (a focusable dialog),
  `Linking`, `LogBox`, `Vibration`, `I18nManager`, `TVEventControl`,
  `TVMenuControl`, `useColorScheme`, `useAnimatedValue`, `processColor` and an
  explicit `PlatformColor` error. `Platform` gains `isTVOS`, `isVision`,
  `isTesting` and `constants`, and `Platform.Version` no longer throws before
  the device version is known.

- `react-native-roku run` confirms the React host through the device console
  when it can open it: it reports `hostReady` and fails with the host's own
  error line (for example `C04_FONT_TIMEOUT`) when the app drew its Scene but
  React never started, and `--logs` streams that same connection without the
  lines the device replays from earlier launches.
- The host signals Roku's `AppLaunchComplete` beacon once the first React
  commit is on screen; before, every app reported its launch as "Pended
  without Render". `"launchCompleteBeacon": false` in `roku.config.json` turns
  it off for apps that signal it themselves after a placeholder screen.
- The React Compiler now runs by default in `react-native-roku build` and
  `dev` (the esbuild bundler). It memoizes your components and hooks, so you
  no longer hand-write `React.memo`, `useCallback` or `useMemo` for good focus
  performance. It compiles only your own source, never `node_modules`, keeps
  source maps, and leaves a component it cannot handle as written, so it never
  fails a build. `babel-plugin-react-compiler` and `@babel/core` are now
  dependencies of the package and an app no longer installs them. Set
  `"reactCompiler": false` in `roku.config.json` to opt out. Metro apps add the
  plugin to their own Babel config (see the getting-started guide).
- `react-native-roku run [--device <ip>] [--profile=production|development]
[--no-build] [--reboot] [--logs]` builds the channel, sideloads it on a Roku in
  developer mode, lets the installer launch it and confirms the app is the
  active app and has drawn (up to 45 s), then prints `Running in 6.8 s.` or one
  JSON object when piped. It reads the installer page for the ZIP's MD5 when
  the installer's reply is lost, never closes and relaunches the app, and, when
  an app is in the foreground but never draws, exits non-zero with one line
  about restarting the device instead of retrying. `--reboot` restarts the
  device first (through the installer's system-update route, like
  `rk device reboot`) and waits for Home; `--logs` keeps printing the device
  console (port 8085) until Ctrl+C. The device address is `--device`, then
  `ROKU_HOST`, then the new optional `device.host` in `roku.config.json`; the
  password is read only from `ROKU_DEV_PASSWORD`. Generated apps get a
  `"device": "react-native-roku run"` script, and the
  [getting-started](docs/getting-started.md) sideload steps now start there.

- `Pressable` takes `tvFocusPresentation` (type `TVFocusPresentation`, exported
  from `react-native-roku/react-native`), a stable API: `{ label: { nativeID,
text } }` moves a title with focus, and the highlight colors are read from the
  style function. `TouchableOpacity` and `TouchableHighlight` do not take the
  prop. New guide: [fast focus moves](docs/tv-focus-performance.md), with the
  exact conditions, the fallbacks, how to check them and the Roku Ultra
  measurements. The `catalog-presented` shelf workload uses the stable name.

- A directional focus move now shows the highlight in its first native update
  for a `Pressable` whose style is a function and whose focused and resting
  results differ only in `backgroundColor`, without passing
  `tvFocusPresentation`. The colors are read by calling the style
  function with `{ focused: true, pressed: false }` and
  `{ focused: false, pressed: false }` when the card becomes the source or the
  target of a move, one extra call per card for a function that is new on each
  render and none once the same function has been asked (a move between two
  cards costs 2 extra calls, or 0 for stable functions). A card is skipped when
  any other style key differs (size, border, `zIndex`; opacity and scale are
  covered below), when the function reads `hovered` or throws (a throw rules out only that function; the next
  new function is asked again), when its background is not the plain generated
  one, or when it passes the explicit prop, which still wins and is the only way
  to present a title. The ordinary React render that follows owns the final
  fields, and a focus request the device does not confirm restores them as
  before. Style functions should be pure. The colors are kept for a card while
  it renders the same style as when they were derived, so an inline style
  function is asked once per card, not once per move; a card that renders a
  different style is asked again. A Pressable render does no extra work for
  this. The 250 ms timer that restores a presentation no longer starts a second
  full commit while the input still waits for the device or another commit is
  unfinished, which could delay the focus observation of the next queued key.
  On a Roku Ultra the first screen update after a focus key on the 24-card
  shelf went from about 34 ms to about 6.4 ms (Solid: 5.1 ms); the title, which
  React still renders, arrives as before.

- Automatic early presentation now also covers `opacity` and `scale`. A
  `Pressable` whose style function returns focused and resting styles that
  differ only in any non-empty combination of `backgroundColor`, `opacity` and
  a `transform` made of `scale`, `scaleX` and `scaleY` steps (for example
  `transform: [{ scale: focused ? 1.08 : 1 }]`) is drawn in the first native
  update after the key, without passing `tvFocusPresentation`. A card that
  changes only opacity or scale needs no background color. The early write
  sets the card's `opacity`, `scale` and, when it differs, `rotation` and
  `scaleRotateCenter`, using the same function the commit uses to turn a style
  into fields, and only when the card's committed fields equal the state it is
  leaving; otherwise the move takes the ordinary path. A property that changes
  must have a value in both states, and a difference in any other style
  (including `zIndex`, size, position, borders, `transformOrigin` or other
  transform steps such as `rotate`) still rules the card out. Explicit colors
  keep winning and present only colors. Style functions are still called once
  per function.

- Development builds explain why a focus move was not drawn early. When a
  directional move onto a `Pressable` with a style function cannot be
  presented, the build prints one `console.warn` line, once per reason per
  card and at most 12 in all, naming the card and the reason: a style property
  other than `backgroundColor`, `opacity` and scale that differs between the
  focused and resting styles, an `opacity`, `transform` or `backgroundColor`
  the early write cannot use, a style function that reads `hovered`, or one
  that throws. When a move's commit changes the text of a `Text` and the card
  that gained focus has no `tvFocusPresentation.label`, it prints one line per
  `Text` suggesting the label. In a development build the card gaining focus
  has its style function called as well when the card losing focus does not
  qualify. Production builds drop the hint code and strings, and call the
  style function exactly as before. See the
  [guide](docs/tv-focus-performance.md#hints-in-a-development-build).

- The shelf benchmark has a `catalog-scale` workload (React only): the plain
  catalog whose card style also scales the focused card by 1.06, to measure the
  automatic early presentation of a color and scale highlight.

- Early focus presentation (`tvFocusPresentation`) now also writes the
  new title of a wrapping label: one with a fixed width and automatic height,
  alone in the flow of a fixed-size box. The renderer lays the new text out
  with the same text layout and fonts as the ordinary path and writes the text,
  line count and new height in the same native transaction as the focus
  request and the colours, so a multi-line title no longer waits for React's
  render. It writes only when the result is exactly what React's commit will
  write: the committed geometry must match the line count times the line
  height, the label may set no layout style but its width, the box may not
  align, wrap or reverse its content or hold another block in flow, and no
  baseline alignment may sit above the label. Fonts that are not ready, raster
  or shadow text and inline or nested text keep the ordinary path. React's
  commit still owns the final fields, and a missing native focus observation
  restores them as before. The key-time layout uses the same paragraph cache
  as the commit, and keeps a title it laid out for the commit that follows, so
  a new short title is laid out once per move instead of twice (a revisited
  title costs no layout and no native width read). After a presentation the
  commit applies fields to the stable tree, solves layout once, reads no text
  from Roku and writes nothing native unless the view scrolls. The shelf
  benchmark has a `catalog-presented` workload (the catalog with presentation
  opted in) to measure it.

- Early focus presentation now prepares the next move. After focus settles on
  a card (the device reported it, no focus request or key is pending and no
  commit is being prepared), the renderer lays out, in idle time, the
  presentation title of each card an arrow key would reach, found the way a key
  finds it from the committed placements. It waits 32 ms, then lays out one
  neighbour (right, down, left, up) per timer turn, 4 ms apart, using the same
  font, width, line height, line limit and layout call as the key-time
  presentation, so the key finds the layout in the paragraph cache and reads no
  text width from Roku. It only fills the cache: it writes no native field,
  requests no focus and does not call application code. It covers only
  neighbours with an explicit `label` that would be presented early, and a
  title that is already cached costs nothing. Any key, focus request, commit,
  change of observed focus, suspension or unmount cancels it, and the next
  commit or focus observation starts it again. On the 24-card catalog replay of
  14 moves, a key laid out and read nothing, where nine of the 14 moves laid
  out a title at key time before. Not yet measured on a device.

- The CLI answers `-h`, `--help` (for each command too) and `--version`. A
  mistake such as an unknown command or `init --help` prints one `Error:` line
  and the usage (exit code 2) instead of a stack trace, and never creates a
  directory named after an option; set `ROKU_DEBUG=1` to see the stack.
- In a terminal, `doctor` prints one line per check, `build` names the ZIP it
  wrote and `dev` prints one sentence per build; through a pipe (scripts, CI),
  or with `ROKU_JSON=1`, they still print JSON.
- `roku.config.json` keys that the package does not know are reported as a
  warning naming the key and the closest known key (`"versoin"`: did you mean
  `"version"`?) by `build`, `dev` and `doctor`.
- The getting-started guide has a Navigation section: a two-screen app with
  state and `BackHandler`, and what the experimental `expo-router` wiring
  supports. The starter's README now describes the generated app.

### Changed

- `Image` `onLoad` and `onError` events now carry React Native's `nativeEvent`
  (`{ nativeEvent: { source: { uri, width, height } } }` and
  `{ nativeEvent: { error } }`). The earlier fields stay: `event.source`
  (with `url` and the new `uri`) and `event.error`. `Image.prefetch` used to
  always resolve `false`; it now resolves `true` after every image loaded.
- **Layout runs on Yoga 2.0.1.** Its asm.js build is vendored as
  `src/layout/yogaAssembly.mjs` (see NOTICE.md) and called through its raw
  unit-specific bindings. `gap`, `rowGap` and `columnGap` are Yoga's own gaps:
  wrapped gaps now work in every direction, alignment and wrap mode instead of
  raising `C03_WRAP_GAP`, and negative gaps still raise `C03_GAP`. Yoga 2 sizes
  a line aligned by baseline from a pass that leaves the items' descent out and
  keeps state between calculations, so such lines are laid out from scratch and
  again until they settle, giving ascent plus descent as Yoga 1 and CSS do; a
  fixed-size box under one is no longer laid out on its own. The
  `yoga-layout-prebuilt` dependency, the build-time nbind preparation in
  `rokuPlugin` and the Metro transformer, and the internal `./build/yoga` export
  are removed.
- Generated channels no longer set `sdk_instant_resume=1`; `"instantResume":
true` in `roku.config.json` turns it back on. On a Roku Ultra, Home pressed
  while an instant-resume channel was still loading (its JavaScript compiling,
  about 4 s for the starter) left the resumed channel hung in 3 of 3 tries, and
  pressed while the host prepared its fonts it ended in `C04_FONT_TIMEOUT` in 4
  of 4; the same sequence without instant resume started normally in 4 of 4. Home now
  closes the app, and returning to it is a cold start.
- Production device builds are minified, and every device build has its
  `let` and `const` lowered to function-scoped `var` (`lowerBlockScoping`,
  exported from `react-native-roku/build/project` for custom SDK pipelines).
  Roku's JavaScript engine gives `let` and `const` function scope, so
  closures made in a loop shared one variable and minified code that reuses a
  name in sibling blocks broke on the device; with both lowered, the starter's
  JavaScript shrank from 2.1 MB to about 0.9 MB, and on a Roku Ultra the time
  from `Main` starting to the host being ready fell from 7.3 s to 5.1 s
  (Roku OS compiles the JavaScript at every launch). Source maps still decode
  to the original sources.
- Seven exports are now stable: `./scene`, `./host`, `./application`,
  `./app-registry`, `./system`, `./image` and `./testing/node`. Generated
  applications import several of them, and stable exports already expose their
  types. [API stability](docs/api-stability.md) now describes the promise for
  1.x: no breaking change to a stable export without a major version.

- `tvFocusPresentation`'s `focusedColor` and `restingColor` are optional and
  are given together; they replace the colors read from the style function. A
  label given without colors now keeps the automatic highlight (before, an
  explicit prop turned it off).

- When the device reports native focus, the application's focus and blur
  handlers still run at once, but React renders their updates afterwards,
  from a microtask queued once the handlers have run, instead of at the end of
  the same call. A native write made by an `onFocus` handler (a `scrollTo`, for
  one) used to share one SDK transaction with React's whole render and commit,
  so on a Roku Ultra it reached the device 29-55 ms after it was made. The SDK
  queues a transaction's commit as a microtask when its first write is made,
  and microtasks run in the order they were queued, so the render now always
  starts after the handlers' transaction has committed and is a transaction of
  its own. This does not depend on timers: a build that rendered from a
  zero-delay timer instead was measured committing the handlers' transaction at
  38 ms, because the Roku runs timers that are already due before the SDK's
  microtask. The render also follows the transaction of any handler of another
  observation in the same drain, such as the blur of the previous card, whose
  updates are still rendered together with the first's. Handlers see the same
  state as before. The work that followed the render (replaying queued
  directional keys, idle prefetching) runs after it. Anything else that enters
  the root first renders what is waiting: a key, `render`, `flush`,
  `refreshNative`, `whenCommitted` and `unmount`. A handler that throws still
  has its updates rendered and the error still reaches the caller; an error
  thrown by the render is rethrown from a timer so it stays uncaught. Only
  focus observations are deferred. A handler that asks for focus on a view that
  is not yet eligible waits for the commit, which renders what the handler has
  made so far; the handler's later updates and React's own queued work still
  render (an earlier version lost them and stopped React rendering default
  priority updates altogether). A call that arrives more than 2 ms after the
  previous one returned is treated as another task, because a microtask can run
  late on a Roku, and renders the earlier updates first. The SDK transaction
  manager's order is covered by a host test that runs the real SDK transaction
  manager; the device effect of this change has not been measured.

- An early focus presentation (card colours and title) is no longer reverted by
  an unrelated native commit that happens before the device reports the move.
  While the focus request is waiting, such a commit leaves the fields the
  presentation wrote as they are; the commit that follows the observation, or
  the rollback after the request expires, writes the final fields as before. A
  scroll written ahead of its render needs no such hold: the root only writes
  it when no commit is unfinished, and the render that carries it follows in the
  same turn.

- A scroll that is not animated (`ScrollView.scrollTo` and `scrollToEnd`, and
  `FlatList.scrollToOffset`, `scrollToIndex` and `scrollToEnd` without
  `animated`) now writes the scrolled content's native translation, and the
  scroll indicator's, in the same native batch as the call, instead of when
  React renders the new offset. The values are the ones React's commit writes
  for that offset: the committed unscrolled translation plus the clamped
  offset, computed the way the field walk does. On a Roku Ultra a focus move
  that scrolled reached its complete state in 38-39 ms while a move that did
  not scroll took 8-9 ms, because the offset only reached the native tree
  through React's commit; this change has not been measured on a device. The
  commit that follows writes nothing more for that offset and leaves the same
  native tree as before, `onScroll` is delivered at the same time with the same
  values, and animated scrolls keep their animation. The write is skipped, and
  React's commit writes the offset as before, when the committed layout cannot
  resolve it: no committed viewport or content size yet, an unfinished commit,
  a committed layout the renderer does not retain (a text provider without
  prepared field fonts), a hidden view or one inside a baseline-aligned
  ancestor, content that is positioned rather than translated, or indicators
  that have not rendered the current sizes. A scroll issued while an early
  focus presentation waits for React shares its rollback, so a `scrollTo` in a
  focus handler needs no extra commit. A focus handler runs when the device
  reports focus, after the presentation's batch has ended, so the write cannot
  join that batch and has one of its own.

- Laying out a paragraph is faster, with identical lines, widths and heights.
  Each prepared font now keeps its last 256 text layouts (text up to 2,048
  characters, up to 8 widths or line limits per text). Layouts are found by
  the text itself and then compared on available width, `numberOfLines`,
  `ellipsizeMode`, `letterSpacing`, `textTransform`, authored `lineHeight` and
  the font's line height, so a lookup builds no key and a layout is reused only
  with the font that produced it (size, weight, style and family never share
  layouts). A text is stored when it is laid out a second time, or at once when
  breaking it took more than two width reads, so titles shown once cost
  almost nothing extra. The layouts are dropped when Roku fonts are
  invalidated or lost, and a replaced or disposed font never serves them
  again; every metrics request still probes the native font first. Text made
  only of Latin-1 characters (ASCII, accented letters, no-break space, the
  middle dot) now finds its line break opportunities in one pass over the
  character codes, skipping Unicode segmentation and the per-character helper
  calls; any other text takes the full path. One layout also reads each
  substring's width from Roku once. For the shelf benchmark's 212-character
  title at 1050 px, a first visit went from 14 width reads (1,229 characters)
  and about 2,000 helper calls to 11 reads (1,019 characters) and one
  212-character pass; a revisit costs nothing. A one-line title now needs one
  width read instead of two. Under `node --jitless` with synthetic widths
  (`benchmarks/text-layout/paragraph-cost.mjs`), a layout that misses costs
  about 0.0028 ms instead of 0.0036 ms and a repeated long title about 0.0003
  ms instead of 0.16 ms. An earlier version of this change was slower on a
  48-row catalog of unique titles on a Roku Ultra (29.7 to 31.4 ms median);
  this version removes the per-layout key, bookkeeping and extra metrics
  object that caused it. On a Roku Ultra it cut the 24-card shelf's focus
  move from 35.0 to 31.8 ms and the 48-row catalog's from 32.0 to 30.2 ms
  (median of four and two launches each).

- When every layout change since the last calculation is inside a fixed-size
  box (numeric width and height, no percentages or auto margins; absolute, or
  in flow without flexGrow) or is a change to the box's own contents, Yoga now
  calculates from that box instead of the root, and only that box's nodes are
  read back. Fixed-size boxes that did not change are read back themselves but
  not walked. A focus move that only changes a title inside a fixed title frame
  lays out 2 nodes instead of the whole screen's 56 on the 24-card catalog, and
  a scrolling move in the 48-row route catalog reads back about 23 records
  instead of 38. Anything else, including a change to a box's own style, still
  calculates from the root. On a Roku Ultra this cut the 24-card catalog's
  focus move from about 43 ms to about 37 ms (median of four launches each,
  key-down to completed swap).

- During rapid single-row scrolling a FlatList may now leave its overscan up
  to half short (or long) before the next batch runs, so a run of moves shares
  one structural commit instead of one per move. The rows on screen and their
  neighbours are always mounted. Once no scroll has arrived for 400 ms the
  window fills to exactly the settled window it had before, so a list at rest
  matches React Native's `windowSize`. On a Roku Ultra the 48-row route
  catalog's time from key-down to the swap after a move's last native update
  went from about 120 ms to about 30 ms (median), and its worst move from
  about 255 ms to about 157 ms.

- `Pressable` runs fewer hooks and allocates less on each render: its identity,
  latest-props holder and field objects live in one memo, an anonymous
  Pressable takes a counter-based id instead of calling `useId` on every
  render, and its input and preferred-focus effects are built once per
  instance. A 24-card focus move runs 205 hooks instead of 301 when the app is
  compiled. On a Roku Ultra the 24-card catalog's focus move went from about
  37 ms to about 34 ms.

- Configuration errors name the file, the field and the value (for example
  `roku.config.json: "name" is "Hello Roku", which is not valid`). `doctor` run
  outside an app says there is no app to check instead of printing a require
  stack (as a failed JSON report through a pipe), a missing dependency or font
  package says to run `pnpm install`, and an invalid or occupied development
  port is reported in one line.

### Deprecated

- `unstable_tvFocusPresentation` is deprecated: it takes the same value as
  `tvFocusPresentation`, keeps working and logs one warning in a development
  build; it stays for at least one more minor release.

### Fixes

- Direction keys are no longer lost while the JavaScript thread is busy. A key
  that waits for a focus move is replayed once the device reports the move,
  also when the report arrives after the move's 250 ms deadline: on the Ultra,
  right after a player screen closed and the menu remounted, the second of two
  Downs was lost in 3 of 135 tries. A key pressed while a screen that has just
  mounted waits for its first focus (`hasTVPreferredFocus`, or focus recovery)
  is also kept and applied once that focus arrives.
- `ScreenStack` no longer remounts the screens below the top one when a screen
  is pushed or popped, so they keep their state.
- With React Navigation's JavaScript stack, the card below shows as soon as the
  card above starts closing, instead of after the animation.
- A `Gesture` builder could be awaited by accident and never settle.
- Back on an app's root screen, with no handler claiming it, now closes the
  app, and so does `BackHandler.exitApp()`. The generated `Main.brs`
  registered its exit observer before `screen.show()`, and on Roku OS 16 such
  an observer never fires, so neither ever closed the channel.

- A persistent layout tree now matches a new tree in three cases where it
  could differ since 0.3.0-alpha.0: wrapping rows with gaps and percentage
  widths after a node leaves or a style changes, baseline alignment with an
  aspect-ratio box or a display:none first child, and wrapped text whose
  width an ancestor's resize changed. Measured text is now measured again in
  each calculation that walks it, and baseline items are laid out again each
  time; layouts without baseline alignment or wrapped gaps do no other extra
  work.

- Directions pressed while a focus move is still being rendered are no longer
  dropped when that render takes longer than 250 ms. The wait for the native
  focus observation now starts after the turn that sends the request. On a
  Roku Ultra, 0.3.0-alpha.0 lost two of nine rapid Downs on the 72-card
  catalog and opened the wrong card.

- A channel now stops its native tasks when it closes, instead of relying on
  JavaScript cleanup that may never get to run. The generated `Main.brs` tells
  the Scene the channel is closing (waiting at most 250 ms for the answer), and
  the text raster, device facts and audio components stop their tasks on that
  signal. Closing no longer starts a task only to stop it, no longer restarts
  the device facts task, and no longer waits for open sockets before telling the
  other tasks to stop. Rebuild channels to pick this up. Not yet confirmed on a
  device: generated channels set `sdk_instant_resume=1`, so Home suspends the
  channel rather than closing it, and a device check of the close path is
  still to do.

- A scroll that shows the scroll indicator writes the indicator's opacity in
  the same native batch as the offset. Before, React's render wrote it
  separately afterwards, and the first scrolling move after the indicator had
  hidden completed only with that render.
- If a deferred focus handler's update, or a callback waiting for it, throws,
  the remaining callbacks still run (they include the replay of directions
  queued during the move), and the first error is reported afterwards.

### Tooling and process

- Seeded fuzz tests check that random key sequences, with focus confirmed after
  random delays and in random orders, end in the same state as a clean render,
  that unmounting at a random moment leaves no timers or errors, and that random
  FlatList scrolls keep visible rows mounted.

- `pnpm test:device-smoke` now waits for the channel to log `RNR_HOST_READY`
  from the current launch before pressing keys. The Scene appears seconds
  before React's first commit, and keys sent in that gap were dropped.
- The benchmark consumers' lockfiles describe 0.3.0-alpha.0 (they still named
  0.2.0), and the deep catalog replay expects the React Native truncation
  ("win…") that 0.3.0-alpha.0 introduced.

## [0.3.0-alpha.0] - 2026-11-26

This release brings the renderer campaign, the public preview and the runtime
checkpoint that an adopting app was running into one branch, and changes how the
package is built, tested and released.

### Fixes

- FlatList no longer re-renders every mounted cell on each scroll commit.
  Cells are memoized, which fixes a large-collection render regression
  introduced by the directional-focus change in d4f751b (the packed
  viewability scenario went from 84/252/288 renderItem calls to 38/114/38).
- When only an inline `keyExtractor`, `getItemLayout` or `extraData` changes,
  FlatList reuses its keys and frames after checking the mounted rows and both
  list ends, so a parent re-render no longer costs O(N).
- Text wrapping keeps accented letters, emoji sequences and flags whole, never
  breaks at a no-break space, always puts at least one character on a line, and
  truncates the last visible line like React Native ("three fo…", not
  "three …"). Plain and nested text now wrap identically.
- Native text-raster and device-facts tasks answer every request, including
  malformed ones, with an error instead of stopping, and restart if they stop.
- SdkSceneGraph removes nodes in time proportional to the removed subtree and
  runs every tree operation inside the SDK transaction.

### Added

- Native Audio component (`RNRAudio`): a seek while paused is held, muted,
  until Pause takes effect; after Resume a stalled clock triggers one seek to
  the paused position. Verified WSS text sockets through
  `RNRSecureTextSocketTask` and `connectSecureTextSocket` in the SDK host.
- `SceneGraphVideo` reports `onBufferingProgress` and
  `getDownloadedTimeRanges()`; `parseDeviceFacts` returns `firmwareBuild`.

- `Text` supports `ellipsizeMode` head, middle and clip for single-line text.
- A top-level `Text` with `onPress` or `onLongPress` is focusable and activates
  on Select. `onPress` on nested Text fails with a clear message.
- TouchableOpacity, TouchableHighlight and TouchableWithoutFeedback, built on
  Pressable, with feedback while focused as React Native shows on TV.
- `roku.config.json` accepts `"version": "MAJOR.MINOR.BUILD"` for the channel
  manifest (default: the app's package.json version).
- `RecordingSceneGraph` rejects node types and field names the pinned Roku SDK
  and this package's components do not define, and NaN or Infinity values.
  Pass `{ strict: false }` for tests that use synthetic nodes.

### Fixes (from the runtime checkpoint an adopting app was using)

- SDK Audio and Video positions and durations are reported in seconds. An
  imperative pause or resume is not sent again when the `paused` prop catches
  up; a seek from paused restores Pause; MP4 HEVC seeks wait for the frame.
- Fonts Roku drops after a resume or during video are replaced, and a commit
  that hits an unloaded font is prepared again once.
- A focus request waiting on a dismissed modal is sent before onLayout
  callbacks, and turning on the screen reader or resuming announces the
  focused control. FlatList keeps mounted rows and their focus when data is
  prepended or reset.

### Changed

- Layout keeps one persistent Yoga node per element and sends Yoga only real
  changes. Paint and transform focus styles (border colour, scale) no longer
  trigger layout work. On a host benchmark of a 240-card catalog with a
  border-colour and scale focus style, a focus move went from about 13 ms to
  0.6 ms once fonts are ready (about 6 ms before fonts are ready). onLayout callbacks from one native commit run in one React
  batch. `createNativeRoot` is split into modules under `src/react-native/root/`.
- Exports carry generated `.d.ts` types (`dist/types`), every export is
  classified stable, experimental or internal (docs/api-stability.md), React
  and esbuild peers are ranges (`~19.2.8`, optional `^0.28.1`), and packed
  archives contain `provenance.json` (commit, tag, clean tree).

- Repeated FlatList keys log a `C05_LIST_KEY` warning instead of throwing.
- Text masks use protocol version 2 and send one alpha byte per pixel (RGBA
  fallback). The Roku font width cache keeps 1,024 recently used widths per font.
- Pressable no longer writes refs during render. Unsupported core components
  fail with plain messages that suggest an alternative.
- Both build paths share one manifest definition, so CLI builds also set the
  splash color.

### Tooling and process

- Unit, build and type checks no longer require 32 GiB of free disk. The
  Python storage-admission system was replaced with a temporary directory per
  lane (deleted on success, kept on failure).
- Added `pnpm test:coverage` (V8, with thresholds), `pnpm test:parity`
  (self-starting comparison with React Native Web), `pnpm test:device-smoke`
  (sideload, launch, keys, screenshot and console checks on a lab Roku), and
  host-performance comparison against a baseline or a base archive.
- CI runs fast checks and coverage on every push and pull request; a nightly
  workflow runs all packed lanes on Linux and macOS, the performance trend and
  the parity check; a device-smoke workflow runs on a self-hosted Roku runner.
- Device campaigns follow docs/campaigns.md: a written plan before device time,
  and raw data kept out of git (enforced for new result directories).

### Earlier changes since 0.2.0

- Reuse committed placement branches and submit the affected native nodes on
  stable React trees. Validate inherited presentation settings, geometry and
  font readiness before reuse. The full placement and submission paths handle
  structure changes, cross-node accessibility and unsupported node shapes.
- Add a standalone catalog with packaged artwork, virtualized rows, modal
  navigation, and restoration of the originating card and scroll position.
  Document physical sideloading, debugging and checksum-based rollback.
- Retain SDK memory diagnostics when a counter is a BigInt. The generated
  logger writes those values as exact decimal strings.
- Draw text in explicit tight line boxes while retaining the authored Yoga
  height and wrapped text.
- Keep Back with the presented Modal when an inner dialog isolates accessibility.

- Keep repeated web-runtime cleanup from retiring a later host's ownership,
  while allowing failed cleanup to be retried. Accept native Canvas image
  source types in the Node adapter and check the real decoder in a typed consumer.

- Share one application lifetime between registered and custom mounts, with
  lazy content/setup, fenced callbacks, shared async disposal and independent
  cleanup after failure. Preserve original startup errors and retire web-global
  leases out of order without overwriting another host.
- Add injected, bounded preview font leases and attached-text observations,
  plus the explicit `/testing/node` text HTTP/image-source adapter boundary.
  Independent packed consumers cover lifetime/resource retirement and actual
  local sockets; runtime graphs exclude Node qualification IO.

- Correct collection alignment to use declared item lengths, retire removed
  header geometry, and preserve the actual footer/inset offset across repeated
  End requests. Defer initial indices until newly arrived data is committed.
  Fixed-seed geometry/input replay and minimized packed-consumer cases cover
  these transitions and explicit-command supersession.

- Resolve direct committed ARIA description relationships separately from names,
  with ordered IDs, native-hint fallback, valid empty descriptions, source
  replacement and bounded modal/live publication. Qualify host and independent
  packed behavior; browser hidden-reference semantics remain distinct.

- Keep NativeWind focus-styled TextInput mounting inside its input owner by
  omitting the pinned engine's synthetic no-op press callback for that component.
  Preserve authored events, other component paths and non-Roku transformers.
  Independent Metro Node/Hermes and SDK checks cover the styled field.

- Release failed text-preparation cohorts immediately and fence late raster
  leases without disturbing committed successors. Observe every started font
  and raster promise even when a later synchronous error prevents the normal
  join. Preserve the original error and exercise bounded-cache recovery through
  an independent packed consumer.

- Isolate Image load state by its source/recycling tuple, reject cross-generation
  readiness and stop public callbacks after reentrant retirement. Release Canvas
  Poster/mask decoder references on replacement, clearing and disposal. Packed
  callbacks and actual browser decode/failure/recovery/pixels pass; device
  raster display and ordering remain pending.

- Deliver FlatList separator highlight/unhighlight and leading/trailing prop
  updates through mounted keyed row controllers. Match upstream item metadata,
  shared grid-row controllers and element pass-through; retire saved callbacks
  when a cell leaves. Packed consumers and visible Canvas highlight/restoration
  checks keep the host behavior distinct from device qualification.

- Virtualize single-axis horizontal FlatList lanes with variable widths,
  x-aligned scrolling, boundaries/insets and bounded retirement. Apply keyed
  anchor replacement before reconciling the new window. Packed large-list and
  visible SDK/Canvas fixtures pass; axis changes require remount, horizontal
  grids stay unsupported, and native scrolling/focus remain pending.

- Route modal Back through committed exposure so nested parent effects cannot
  intercept their child's Back. Retain closing/reversal ownership and fence
  retired route portals, animation completions and held input. Physical remote
  and focus behavior remain device-pending.

- Add fixed-height vertical FlatList columns with original item callback indices,
  upstream row-index geometry/scrolling, row styles/separators, keyed lifetime
  rules and complete bounded windows. Reject horizontal grids and column-prop
  changes without remount. Exercise 30,001-item packed consumers and a visible
  SDK/Canvas fixture; native scrolling, focus and performance remain pending.

- Parse ARIA label ID lists with HTML whitespace while retaining explicit native
  alias IDs. Resolve committed label relationships after modal exposure, without
  tree-order-dependent chaining; retain reference order, repeated references,
  missing-source fallback and replacement cleanup. Native speech/traversal and
  the complete HTML accessible-name algorithm remain outside this host subset.

- Preserve primary interruption diagnostics and the caller's SIGTERM handler
  when process cleanup raises; keep failed inputs and propagate cleanup errors.
  Permit explicitly authorized workspace retained ceilings through 80 GiB total,
  preserving the other limits and conservative defaults for unconfigured stores.

- Cancel held JS input and pending background focus when an external editor is
  admitted, preserving a newer reentrant focus attempt. Exercise the real SDK
  revision/close protocol through mounted React inputs with controlled edits,
  queued successors, missing acknowledgements and complete cleanup. Native
  keyboard focus and physical remote delivery remain unqualified.

- Reuse settled Yoga geometry for equivalent React commits and declarative
  opacity-only updates, retaining React effects, current handlers, native writes
  and complete retirement. Changed layout, async fonts, complex inline/raster
  text and explicit native refresh keep the full layout path. The current host
  benchmark accepts explicit consumer inputs and distinguishes structural work
  from uninstrumented Mac timing; firmware performance remains unqualified.

- Persist approved workspace qualification policies with store-bound provenance,
  complete recovery-headroom admission and real inherited-owner validation.
  Other stores retain conservative defaults.

- Preserve authored ARIA current/invalid/popup state, heading levels,
  orientation and role descriptions in committed host semantics and English
  Audio Guide requests. Reconcile focused/live updates, token fallbacks,
  descriptor removal and retirement without exposing secure field values or
  adding native SceneGraph fields. Native traversal/actions/speech still need
  separate qualification.

- Deliver observed editor selections through `TextInput.onSelectionChange`.
  Native dialog carets use text prefixes for UTF-16 conversion; Canvas reports
  actual ranges and caret-only movement. Replays, controlled corrections,
  reentrant callbacks and subscription retirement keep their original request
  lifetime. Native ranges, programmatic selection and firmware behavior remain
  unqualified.

- Publish observed modal text edits through ordinary `TextInput.onChangeText`
  before submission. Reconcile controlled formatting/rejection without reopening,
  suppress programmatic echoes and duplicate accepted-value changes, preserve
  already observed edits on Cancel, and fence reentrant/retired subscriptions.
  SDK and Canvas ports share the optional `TextEntrySession.subscribeText`
  contract; native keyboard and voice behavior remain device-pending.

- Fence animation admission, sampling and publications across reentrant
  cancellation/listener callbacks. A replacement owns one clock, canceled
  samples cannot overwrite it, and nested publications cannot deliver stale
  values afterward. Reconcile derived-value closures after React commits,
  replace conditional subscriptions, preserve inline timing clocks and retire
  mapper work before cancellation callbacks.

- Bound local qualification storage and retire verified temporary environments.
  Count explicitly tracked reuse inputs and stable generated outputs in the
  cumulative budget as well as fresh cohort directories.
  Retire unused per-lane dependency caches after exact-archive proofs, retaining
  source inventories, complete generated trees and the SDK/browser dependency.

- Update active modal text drafts for controlled value changes and imperative
  edits without reopening or fabricating input events. Fence submissions that
  race a native update using editor revisions; keep old ports' missing update
  capability explicit. Native editing behavior remains unqualified.

- Serialize secure strings in a nonempty versioned encrypted envelope, preserving
  empty values and escaped UTF-16 surrogates while retaining legacy credential
  reads and fail-closed native-decryption handling. Native protection and durable
  device behavior remain unqualified.

- Batch offscreen keyed collection rows with explicit limits, intervals and
  interaction-aware cancellation, retaining visible priority and native identity.
  Apply declared initial indices after header/inset measurement and respect the
  minimum eligible visible anchor index. Native scrolling/performance remain
  unqualified.

- Add focused modal `Keyboard.dismiss` and observed `keyboardDidHide`, preserving
  submission ordering and fencing replacement, reentrant focus and retired roots.
  Separate SDK logical cancellation from native close acknowledgement, bound
  missing acknowledgements, and add a reusable Canvas text-entry port to the
  default preview. Keyboard geometry/will/show events and firmware remain outside
  the qualified subset.

- Add object-handle accessibility focus requests, route tag/ref requests to their
  owning root and retain TextInput host aliases through native-ID replacement.
  Preserve visibility, modal, delayed-commit and retired-reference fences.
- Retain explicit View/Text focus admission and announce toggle pressed states
  through the common accessibility semantics on observed focus and updates.

- Add public Metro browser Fast Refresh sessions, static update chunks, original
  patch source maps and a reusable project development server. Preserve safe
  component state, recover from module/render/build errors, reload for unsafe
  lifetimes and retire the runtime with its host. Add a sixth independent packed
  consumer lane; native stateful hot reload remains unqualified.

- Own static raster compilation, embedded URI registration, Metro density/cache
  restoration and SDK image imports in the public build package; use the same
  prepared image bytes in default SDK and browser builders.
- Return source/dependency metadata for the actual Metro output chunks, retain
  configured serializer hooks, and reject invalid JavaScript factories before
  publishing any frontend files.
- Return Metro's complete asset inventory, including density variants and
  asset-plugin metadata, for consumer-owned image compilation and SDK imports.
- Select one React/JSX entry implementation before Metro dependency collection
  in either profile, retaining source offsets and rejecting changed wrappers.
- Qualify fresh Metro CLI setup, types/doctor, actual SDK output and browser
  edit/error/fix/reload/activation through the shared browser journey; include
  both Metro lanes in local full and exact-archive candidate qualification.
- Add `init --bundler=metro`, the optional Metro project/SDK path and public
  `buildRokuMetroModules`; preserve module order/cache and source maps, prepare
  complete Intl data before file-map scanning, and bound SDK code modules.
- Add an optional Metro Babel transformer using the common Hermes-safe Yoga and
  NativeWind preparation, immutable input snapshots and dependency-aware cache
  keys; preserve other platforms and the application's configured transformer.
  Add a separate independent archive/Metro/SDK qualification command.
- Describe production/development compilation profiles in the public project
  builder and environment types, including prepared and SDK build results.
- Retain bounded native video error codes and structured categories; publish
  late details separately from the single failure edge, omit raw diagnostics,
  and fence callbacks from retired content.
- Navigate renderer-owned directional edges using committed transformed bounds,
  preserving explicit semantic links/stops, input ownership and modal fences.
- Resolve explicit logical font families and static normal/italic weights to
  physical assets in the shared metrics, Label and raster resource owner and
  public SDK/browser builders; reject unavailable synthetic styling.
- Add an explicit tabular-number font profile using the font's actual single-glyph
  OpenType substitutions, renamed assets and common label/raster face selection.
- Keep non-touch TV focus independent of pointerEvents and accessibility
  exclusion; retain explicit modal, disabled and display-none input fences.
- Resolve absolute inset, axis and edge aliases with explicit-side precedence,
  percentage geometry and negative overflow in the admitted LTR layout.
- Revalidate delayed focus after modal dismissal against the committed tree;
  reject hidden targets and cancel held presses across visibility/modal changes.
- Add opt-in development root StrictMode replay, fence replayed ref/tag focus
  requests, suppress replay-only modal dismissal, and order nested modal
  isolation by native hierarchy.
- Add ordinary native-ref `focus()` and tag-based accessibility focus requests;
  fence retired refs and delayed measurements/requests across same-ID replacement.
- Keep TextInput handles stable and cancel/fence dialog work on background and
  replacement, including requests made through a retained old handle.
- Normalize primitive accessibility roles, RN/ARIA state/value/label aliases,
  hints and labelled-by text into committed host semantics; announce observed
  focus and live updates through Audio Guide. Retain English/native-review limits.
- Isolate modal accessibility and background input through animated retirement.

Public releases are immutable. Before 1.0, breaking public contracts require a
minor-version change. New adapters and changes to supported versions require
updated compatibility evidence. See [maintenance](docs/maintenance.md).

## [0.2.0]

First developer preview under MIT.

- Replay queued directional input before Select and activate the destination
  after native focus is observed. Imperative focus changes still fence input.
- Reuse solved geometry for fixed-size plain labels that supplied no intrinsic
  measurement. Apply current text normally. Reuse unchanged native fields while
  preserving event subscriptions, child order and activation writes.
- Build an independent app from the included initializer. Release preparation
  seals the exact archive for staging under the `preview` dist-tag.

- Admit native focus before fencing remote input. Refused disabled, hidden or
  modal-isolated requests preserve another control's held press and earlier
  eligible requests. Retire pending fences when their target becomes ineligible,
  preserve reentrant focus ordering and disable native focus outside a modal.

- Capture and bubble observed focus/blur through committed View and ScrollView
  ancestors. Events retain measurable target/currentTarget instances and support
  propagation cancellation. Focus requests remain separate from observations;
  portalled modal focus does not enter background scroll ancestors. Authored empty
  native IDs retain their place in the observation path.
- Lay out wrapped nested Text through measured attributed runs and retained
  one-line native styled labels. Preserve colors/fonts, explicit blank lines,
  authored line heights and tail ellipsis; retire removed lines on resize or
  ancestor removal. Tracked/shadowed mixed paragraphs and device fidelity remain
  outside this qualified subset.

- Add explicit production/development compilation profiles.
  Finite builds now default to production React; previews default to development.
  Development SDK artifacts have independent paths and ZIPs record their profile.
- Execute Modal fade/slide transitions through the shared JavaScript animation
  executor, retaining portal/Back ownership through close and cancelling stale
  completions when reopened or unmounted. Physical presentation remains pending.
- Export the portable text-fetch factory and request/response/redirect types.
  Verified transports can explicitly admit strict redirect refusal; the pinned
  SDK port still rejects it before IO. Preserve cloned policy, strip fragments
  and reject redirect results defensively without treating that as hop proof.
- Add the nonvisual `SceneGraphAudio` resource through `/media`, with explicit
  stream formats, observed state/position/duration/codec/error fields, paused
  seeking and stop-before-removal cleanup. Playback rate and fractional volume
  are outside this native subset; physical decoding remains unqualified.
- Keep small frontends in one build and retire abandoned partition-attempt
  outputs without touching caller-owned files or buffered builds.
- Support collection separators and extraData invalidation while preserving
  retained native rows for clipping hints. Correct immediate scroll-to-end when
  measured tail rows replace estimated geometry.
- Add opt-in English Intl bootstrap for number/currency/compact formatting,
  calendar/time-zone formatting, locale canonicalization and collation through
  pinned FormatJS packages. Configure the polyfill from observed device time zone.
- Load fallback calendar/collation data only when needed, avoiding large table
  decoding on hosts with working native Intl while preserving the full fallback.
- Retire SDK HTTP abort listeners even when firmware never completes a cancelled
  operation or its native abort callback throws; native IO remains device-pending.
- Preserve `Request` credentials/redirect policies through cloning and reject
  unsupported policies and embedded URL credentials before network dispatch.
- Admit `View.collapsable` while preserving native group identity and measurement
  for both values; layout-only view removal is not performed.
- Admit text entry through a scoped native StandardKeyboardDialog port, with
  explicit submit/cancel, masked input, bounded length and late-result fencing.
- Add normalized-history `router.dismissTo`, provider-bound navigation hooks and
  safe retirement when multiple router providers unmount out of order.
- Keep canonical path parameters isolated from conflicting query values and
  snapshot array parameters without retaining mutable caller-owned arrays.

## [0.1.0]

Unpublished experimental beta. No public license has been selected.

- Extract React/SceneGraph rendering, layout, input, services and build adapters.
- Add a standalone generator, AppRegistry entry, SDK build and Canvas development loop.
- Qualify packed independent consumers and their component/library contracts.
- Add compatibility inventory, toolchain checks, release preparation and development cleanup.
- Emit build identity and native ready/memory/error diagnostics from generated SDK startup.
- Add connected cold-start collection with stale-build, runtime-error and foreground guards.
- Honor configured native application/storage names and clean up failed development startup.
- Use explicit pnpm script invocation for the application doctor.
- Keep offline SDK startup independent of missing firmware fetch metadata; fence
  unsupported cancellation, normalize native response headers and reject late aborted bodies.
- Detect atomic configuration replacements through file metadata and watch inputs
  before cold compilation so startup edits cannot be missed.

Hardware qualification, complete upstream API coverage, full Metro-to-SDK
integration and state-preserving Fast Refresh remain open.
