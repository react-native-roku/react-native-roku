# Stable release checklist

> Versioning changed on November 30, 2026: the next candidate is `0.86.0-rc.1`
> (see [versioning](versioning.md) and [maintenance](maintenance.md#versions-and-releases)),
> and the `1.0.0-rc.*` versions below will be deprecated once it is published.
> The evidence rules on this page still apply to the 0.86 line; the version
> numbers, tags and branch names below are those of the 1.0 candidates.

This page records the evidence for the first stable release candidate,
1.0.0-rc.1, and what stands between it and publication, as of
November 29, 2026. The version was the owner's decision. Pushes, the release
workflow and publication stay with the owner; nothing here has been published.

## Evidence on the release candidate

Tag `v1.0.0-rc.5`, November 30, 2026. It is `v1.0.0-rc.4` plus faster
layout of text-heavy screens, six library adapters, module device records and
two fixes (focus after Back through browsed screens, NetInfo at mount); rc.4
was `v1.0.0-rc.3` plus a channel built as a classic script, a faster Intl
start and four drawing fixes; rc.3 was `v1.0.0-rc.2` plus text drawn,
shadowed and encoded on the device; rc.2 was `v1.0.0-rc.1` plus the text
raster fix and release workflow fixes (see the changelog). Device results are
from one Roku Ultra 4850X on Roku OS 16.0.4 with SDK 2.19.1. Details and raw
numbers: the
[release candidate record](../benchmarks/navigation/results/2026-11-29-release-candidate/README.md).

- **Layout, adapters and focus (rc.5).** After Player's settings screen
  first changes, the next layout takes 415 ms instead of 2,983 ms, and a
  text-dense settings journey makes a choice in 1.1 s instead of 1.8 s. The
  [adapter tour](../benchmarks/navigation/results/2026-11-29-adapter-tour/README.md)
  passes all 26 checks on the Ultra (rc.4's NetInfo check fails). A
  [stack of browsed screens](../benchmarks/navigation/results/2026-11-29-stack-focus/README.md)
  returns focus to each opener on Back where rc.4 sent it to the first card,
  and 1,200 pushes and pops keep
  [flat memory](../benchmarks/navigation/results/2026-11-30-stack-soak/README.md).
  A 1,500-module app reaches `AppLaunchComplete` in 4.6 s (4.1 s with
  `React.lazy` screens, [large app record](../benchmarks/navigation/results/2026-11-29-large-app/README.md));
  the starter's cold start (2.0 s), focus timing and video (32/32) match rc.4.
  These ran on unreleased snapshots of the branch; the release archive passes
  the checks below.
- **Startup (rc.4).** The SDK build wrapped the channel in one function, so
  Hermes copied every top-level binding each time it compiled a function on
  its first call: about 5 ms per module. Built as a classic script, Player's
  fixture build reaches `AppLaunchComplete` in 10.4 s instead of 33.4 s (with
  its own Metro inline requires), and the starter apps in 1.9 s instead of
  2.8 s; focus moves are unchanged. Mixed-style text, mitred borders and long
  shadowed lines are drawn correctly
  ([startup record](../benchmarks/navigation/results/2026-11-29-startup/README.md)).
- **Native text drawing (rc.3).** Letter-spaced and shadowed text no longer
  crosses to JavaScript: the device draws it, blurs any shadow and writes the
  PNG. With Player's fixture build on the Ultra, the first detail page opened
  in 2.8 s instead of 37 s and `AppLaunchComplete` came at 33 s instead of
  66 s; its screens match rc.2's. The settings journey also waits for a
  shadowed line now.
- **Text raster (rc.2).** Player's TV app did not start on the Roku with
  rc.1: its letter-spaced text goes through the device's text raster, whose
  alpha readback took 74 s for one mask, past the 20 s deadline. rc.2 sends
  RGBA instead (milliseconds). The settings journey now waits for a
  letter-spaced line drawn by the raster; the rc.1 archive fails it at its
  first state and the fixed runtime passes. With the fix, Player's fixture
  build starts, opens a detail page and returns with Back on the Ultra.

- **Release archive.** Every device check that
  `scripts/write-device-evidence.mjs` requires runs on the exact archive that
  the release workflow made from the tag: the device smoke test, the image,
  settings (with its letter-spaced and shadowed raster lines), saved-settings and catalog
  journeys (untraced) and the physical clipping check (24 corner
  observations). A local pack of the tag is byte-identical once unpacked but
  compresses differently, so the checks run on the workflow's archive. `release-evidence/device.json`
  names the archive's SHA-256 and the results; the archive records the tagged
  commit, so they cannot be written into this page.
- **Host checks.** `pnpm check` passes on the tagged commit (format, types,
  1,924 unit tests, 260 build tests, the navigation suites and every packed
  qualification lane). The API check classifies 82 exports: 16 stable, 48
  experimental and 18 internal.
- **Residency soak** (`af235da`): 600 rounds of catalog navigation, 14,400
  remote inputs in 38 minutes, every round completed. Resident memory reached
  68 MiB by round 40 and stayed at 69 MiB to the end; the previous candidate,
  `8a90777`, grew from 62 to 218 MiB in the same soak. The time from a key to
  its observed result stayed at 53 ms (median).
- **End-user soak** (`af235da`): 120 sessions in a row of a cold launch, ten
  navigation keys and Back on the first screen to close. None froze, every one
  closed with `EXIT_USER_NAV`, the channel was gone a median 275 ms after Back
  (at most 283 ms), and the console showed no errors.
- **React Navigation.** An unmodified native-stack app and an app with bottom
  tabs around a JavaScript stack run on the Ultra with no focus code: focus
  starts on the first item, follows each pushed screen and returns to the
  opener on Back, the tabs switch from the remote, and Back on the first
  screen closes the channel. In soaks, 360 rounds of the native-stack journey
  (720 pushes and 720 Backs) all passed and memory levelled off at 71 MiB. In
  75 rounds that each start and stop both video players, every player that
  opened played; two rounds failed before opening one because a remote key was
  lost, which is fixed (150 clean tries since).
- **Focus timing and cold start** against the build before the library
  adapters (`97c4a19`): on the 24-card shelf the new card shows 6.4 ms after
  the key (median; control 6.4 ms); on the holdout FlatList the move's complete
  state arrives in 10.1 ms (control 9.3 ms); the starter reaches
  `AppLaunchComplete` in 2.79 s (control 2.92 s; 12 launches each, none
  frozen). The deep 64-card route passes.
- **Found and fixed during qualification**, each with a host test: system font
  names such as `sans-serif` (React Navigation's default theme) failed to
  render; after visiting a tab bar, a pushed screen lost focus to it; direction
  keys were lost while the JavaScript thread was busy (right after a player
  screen closed, 3 of 135 tries lost a Down); and three video source errors
  found by an independent review.

## Resolved on this branch

- **API classes.** `./scene`, `./host`, `./application`, `./app-registry`,
  `./system`, `./image` and `./testing/node` are stable, because generated
  applications import several of them and stable exports already expose their
  types. [API stability](api-stability.md) describes the 1.x promise. Still
  experimental on purpose: the exports that have only host tests (SVG,
  Reanimated, the routers, safe-area, secure storage, crypto), `./media` and
  the library adapters, and the custom-pipeline helpers. Stable
  `NativeRootOptions` still names types from four experimental subpaths
  (`./services`, `./vector`, `./graphics`, `./text-raster`); the stability page
  says so.
- **Wording.** README.md, docs/maintenance.md, docs/compatibility.md,
  docs/getting-started.md, docs/upgrading.md, AGENTS.md and the package
  description no longer call the package an experimental developer preview.
  The compatibility page says which surfaces have device evidence and which
  have none.
- **Version-dependent edits.** `pnpm release:stable 1.0.0-rc.1` set the
  version and the `qualified` phase and dated the changelog; a candidate keeps
  the `next` dist-tag and the `react-native-roku@next` install commands.
  `pnpm release:stable 1.0.0` later promotes the candidate: it switches the
  dist-tag to `latest` and the install commands to the plain package name.
- **Registry.** `compatibility/registry.json` keeps `device: "pending"` for
  every module, and `pnpm check:compatibility` requires it: that field is a
  per-module qualification, which the journeys and soaks are not. Nothing in
  `build/release.mjs` asks for it to change.

## What remains for the owner

1. **Push to the configured repository.** `package.json` and the npm trusted
   publisher in `config/release.json` name `react-native-roku/react-native-roku`,
   and `release.yml` stages only from that repository. Push `release/1.0` and
   the tag `v1.0.0-rc.1` there.
2. **Run `release.yml`** on the tag with the inputs blank (the preparation
   run). Compare the SHA-256 of its tarball with the archive the device
   evidence names (below). If they differ, the device evidence must be written
   again from the workflow's archive; see
   [maintenance](maintenance.md#versions-and-releases).
3. **Stage.** Dispatch `release.yml` again on the tag with
   `preparation-run`, `tarball-sha256`, `seal-sha256`, `clipping-receipt` and
   `device-evidence` (the contents of `release-evidence/device.json`).
4. **Approve** the staged version with 2FA after comparing its SHA-256. A
   candidate publishes under `next`; npm has `latest: 0.2.0-preview.3`,
   `preview: 0.2.0-preview.1` and `next: 1.0.0-rc.1`.
5. **Release notes.** Copy the known limitations below, and say that the
   adapters listed as experimental are host-tested or device-checked only in
   the journeys named in the record.
6. **Promotion.** After the candidate has been used, `pnpm release:stable
1.0.0` promotes it; it needs the same device evidence on its own archive.

## Known limitations to state in the release notes

- Library adapters implement subsets, listed export by export in
  `compatibility/registry.json`, and each module's `device` status stays
  `pending`. React Navigation has no native transitions, native headers, touch
  gestures or deep links, and the drawer has not been tried. Transparent
  native-stack presentations (`transparentModal`, `containedTransparentModal`,
  `formSheet`) hide the screen below; use `Modal` for overlays. React
  Navigation's tab buttons have no focused style of their own, and a tab
  without `tabBarIcon` shows a placeholder glyph that the app's font may draw
  as an empty box.
- `react-native-video` and `expo-video` letterbox video, play at normal speed,
  mute for volume 0 only, and draw no native controls, subtitles, DRM or
  picture in picture. NetInfo reports no addresses, network names or signal
  strength. `react-native-device-info` answers its Android build getters
  `"unknown"`. `react-native-localize` takes number, clock and currency
  conventions from a small table. `react-native-config` values are built into
  the channel and are not secret. `SplashScreen` (expo-splash-screen and
  Expo Router) holds the AppLaunchComplete beacon rather than a drawn splash,
  and `expo-font` reports the fonts declared in `roku.config.json`; system
  names such as `sans-serif` draw in the default family.
- A Metro build that fails on a native-only library does not name the library
  as the esbuild build does; the build warnings for bundled native-only
  libraries work with both bundlers.
- Focus recovery follows tvOS and Android TV: an app that leaves nothing
  focused gets its top-left control focused, and closing a screen or modal
  returns focus to the control that opened it. An app that wants no focus on
  a screen must give it no focusable control.
- A focus move whose title comes from React state (no `tvFocusPresentation`
  label) completes 18 to 23 ms after Solid on the measured shelf; the
  highlight alone is presented early automatically.
- Deferred focus handlers are grouped by a 2 ms window: handlers of one native
  event that arrive further apart render separately (correct, but not batched).
- Closing an SDK channel with ECP `exit-app` takes about 5 s on the Ultra for
  every SDK channel, React or Solid
  ([exit report](../benchmarks/navigation/results/2026-11-27-exit-behaviour/README.md));
  Back on the first screen closes it in about 0.3 s.
- With `exactOptionalPropertyTypes`, `@roku-sdk/solid` 2.19.1 reports one type
  error of its own; `rk build` prints Babel "deoptimised styling" notes from
  `@roku-sdk/tooling`.
- Text with `letterSpacing` or a text shadow is drawn by the device's text
  raster, one native draw per text (about 0.1–0.25 s each on the Ultra);
  plain text uses native Labels. Native shadows approximate the canvas
  preview's Gaussian blur. When a line drawn at the bitmap's font size is
  wider than its measured width, the raster draws that text up to 15%
  smaller.
- Large apps: on the campaign branch after rc.3, Player's fixture build
  reaches `AppLaunchComplete` in about 10 s on the Ultra instead of 33 s
  ([startup record](../benchmarks/navigation/results/2026-11-29-startup/README.md)).
  Its remaining start is mostly its own first render and the commit of the
  home screen.
- A structural commit (for example a FlatList window mounting new rows) walks,
  lays out and plans the whole mounted tree, so its cost grows with the window.
  On the holdout screen the commit that mounts three offscreen rows lands about
  145 ms after the key on the Ultra (the p95 of a focus move there); a key
  pressed during it waits. `src/react-native/holdoutWindowGrowth.test.ts`
  breaks it down by phase on the host.
- Launch freezes: Perfetto tracing enabled for the developer channel lasts
  until a reboot, and with nothing reading the trace the seventh launch never
  runs `Main`; the Roku then starts no channel until it reboots. People using
  a store channel cannot enable tracing; a restart clears it. See
  [compatibility](compatibility.md).
- Instant resume is opt-in (`"instantResume": true`): with it, Home pressed
  while the app is still loading left the resumed app hung or failing with
  `C04_FONT_TIMEOUT` in every try. Without it (the default), returning after
  Home is a cold start.
- Cold start: Roku reports the starter launched in about 2.8 s on the Ultra
  (`AppLaunchComplete`, median of 12 launches; 5.4 s with Yoga 1.10). Roku OS
  compiles a sideloaded app's JavaScript (about 0.7 MB minified) at every
  launch, and much of the start is that compilation
  ([where the start goes](../benchmarks/navigation/results/2026-11-28-yoga2/README.md#where-the-start-goes)).
  Store packages can carry Hermes bytecode instead; the Ultra refuses bytecode
  from a developer channel, so measure it with a beta channel
  (`benchmarks/bytecode.mjs` converts a built ZIP) before relying on it.
- Only one device model was measured (Roku Ultra 4850X). Lower-tier Roku
  hardware, physical text entry and spoken screen-reader output have no device
  evidence.

## Next performance work

Reusing the previous walk, layout and native plan for unchanged subtrees in a
structural commit is the largest remaining saving for list-heavy screens. It
touches placements, accessibility and scrolling, so it needs its own campaign.
