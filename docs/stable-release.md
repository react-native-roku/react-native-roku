# Stable release checklist

This page lists what stands between the current branch and a stable release,
as of November 28, 2026. The version, the release phase, tags and publication
are owner decisions. The branch prepares everything else: the wording, the API
classification and a script that applies the version-dependent changes in one
step. It has not run that script, and nothing here has been published.

## Evidence on the release candidate

Branch `stable/1.0`, November 28, 2026. Device results are from one Roku Ultra
4850X on Roku OS 16.0.4. Details: the
[stability report](../benchmarks/navigation/results/2026-11-28-stability/README.md)
and the [commit path report](../benchmarks/navigation/results/2026-11-27-commit-path/README.md).

- Release candidate `8a90777` (archive SHA-256 `327dc5e1…`): `pnpm check:fast`
  (1,633 unit tests, 211 build tests and the navigation suites) and every
  packed qualification lane (consumer, SDK, development, Metro, Metro
  development, fast refresh, core UI parity) pass; `pnpm release:prepare`
  classifies 64 exports (16 stable, 29 experimental, 19 internal) with no API
  failures, and its only blocker is the release tag.
- Device gates on that candidate: smoke, image catalog, settings, settings
  storage and the deep long route all pass (images, storage and deep long each
  after one reboot, when the lab runner's own relaunch froze the device), and
  the physical clipping check on the same archive passed all 24 corner
  observations. Its hour-long residency soak (600 rounds, 14,400 remote
  inputs) completed every round; resident memory rose from 62 MiB to about
  218 MiB in the first 240 rounds and stayed there, the React tree stayed
  constant, and SceneGraph nodes were reclaimed in cycles (8,622 to 833 near
  round 450).
- Timing against the previous champion: the plain catalog shelf completes its
  focus moves in the same time (33.4 against 33.6 ms with the title, 6.7
  against 6.4 ms to the first swap), and the holdout screen's median move
  takes 8.5 ms against 32.0 ms.
- New on this branch, measured on the device: an opacity and scale highlight
  is drawn 7.2 ms after the key instead of 41.5 ms; the default React Compiler
  completes a plain screen's moves in 33.7 ms instead of 44.1 ms; the
  starter's time from `Main` to host ready fell from 7.3 s to 5.1 s with
  minified, lowered builds; Back on the root screen closes the app.
- End-user soaks (cold launch, navigation, Back to exit, relaunch): on the
  candidate's default build, 119 consecutive sessions with the relaunch about
  1.5 s after the exit, all clean; with instant resume (now opt-in), one
  freeze in 36 such sessions.
- Earlier on the same day's candidate: the full-state Solid scorecard and
  residency soaks of 100 and 600 rounds (flat memory, reclaimed SceneGraph
  nodes).

## Resolved on this branch

- **API classes.** `./scene`, `./host`, `./application`, `./app-registry`,
  `./system`, `./image` and `./testing/node` are stable, because generated
  applications import several of them and stable exports already expose their
  types. [API stability](api-stability.md) describes the 1.x promise. Still
  experimental on purpose: the exports that have only host tests (media, SVG,
  Reanimated, the routers, safe-area, secure storage, crypto) and the
  custom-pipeline helpers. Stable `NativeRootOptions` still names types from
  four experimental subpaths (`./services`, `./vector`, `./graphics`,
  `./text-raster`); the stability page says so.
- **Wording.** README.md, docs/maintenance.md, docs/compatibility.md,
  docs/getting-started.md, docs/upgrading.md, AGENTS.md and the package
  description no longer call the package an experimental developer preview.
  The compatibility page says which surfaces have device evidence (focus and
  navigation, images, settings storage, text display, Back and exit) and which
  have none (video and audio, SVG, Reanimated, the routers, safe-area, secure
  storage, crypto, physical text entry, spoken screen-reader output,
  lower-tier hardware).
- **Version-dependent edits.** `pnpm release:stable <version>` sets the version,
  `publishConfig.tag` and `distTag` to `latest`, the `qualified` phase, the
  dated changelog heading with a fresh `## Unreleased`, and replaces
  `react-native-roku@next` in README.md, docs/getting-started.md and
  docs/upgrading.md. Its tests run it on a copy and check that
  `build/release.mjs` accepts the result except for the device evidence.
- **Registry.** `compatibility/registry.json` keeps `device: "pending"` for
  every module, and `pnpm check:compatibility` requires it: that field is a
  per-module qualification, which the journeys above are not. Nothing in
  `build/release.mjs` asks for it to change.

## What remains for the owner

1. **Choose the version and run the script.** `build/release.mjs` treats any
   version from 1.0 as stable and then requires `phase: "qualified"` plus
   `release-evidence/device.json` naming the release commit and archive
   SHA-256. Run `pnpm release:stable <version>` from a clean tree, review the
   diff and commit it. The script refuses a prerelease, a version below 1.0, a
   dirty tree and a tree it has already prepared. The first stable version
   publishes under `latest`; npm currently has `latest: 0.2.0-preview.3` and
   `preview: 0.2.0-preview.1`, and no `next`.
2. **Device evidence for 1.0.** `release-evidence/` is ignored by git and
   `pnpm release:device-evidence` writes `release-evidence/device.json` from
   the device checks of the exact release archive (smoke, navigation journeys,
   physical clipping check); see
   [maintenance](maintenance.md#versions-and-releases). The release workflow
   takes the same file as its `device-evidence` input. The script sets the
   `qualified` phase before this evidence exists, so `pnpm release:check` fails
   until the evidence is written.
3. **Tag.** Tag the reviewed commit `v<version>` and run `pnpm release:check`.
4. **Run `release.yml`** on the tag, then build the device app from that
   archive, pass the navigation journey and the physical clipping check, then
   stage and approve. The clipping check passed on the release candidate's
   archive (`8a90777`, `327dc5e1…`, all 24 corner observations); the receipt
   the workflow takes must come from the tagged release archive, so it has to
   be run again on that archive.
5. **Release notes.** Copy the known limitations below, and say that the
   adapters listed as experimental are host-tested only.

## Known limitations to state in the release notes

- A focus move whose title comes from React state (no `tvFocusPresentation`
  label) completes 18 to 23 ms after Solid on the measured shelf; the
  highlight alone is presented early automatically.
- Deferred focus handlers are grouped by a 2 ms window: handlers of one native
  event that arrive further apart render separately (correct, but not batched).
- Closing an SDK channel with ECP `exit-app` takes about 5 s on the Ultra for
  every SDK channel, React or Solid
  ([exit report](../benchmarks/navigation/results/2026-11-27-exit-behaviour/README.md)).
- With `exactOptionalPropertyTypes`, `@roku-sdk/solid` 2.19.1 reports one type
  error of its own; `rk build` prints Babel "deoptimised styling" notes from
  `@roku-sdk/tooling`.
- A structural commit (for example a FlatList window mounting new rows) walks,
  lays out and plans the whole mounted tree, so its cost grows with the window.
  On the holdout screen the commit that mounts three offscreen rows lands about
  157 ms after the key on the Ultra; a key pressed during it waits.
  `src/react-native/holdoutWindowGrowth.test.ts` breaks it down by phase on the
  host (no single hot spot; smaller batches shorten each commit by only about
  28% and double the total work).
- Launch freezes: a developer channel launched while a previous instance is
  still starting or being force-closed can leave the Ultra unable to start any
  channel until a reboot. A plain BrightScript channel froze the same way, and
  automation that closes and relaunches the installer's launch produced it
  most often; `react-native-roku run` does not do that. The same freeze
  followed 2 of 100 relaunches of instant-resume builds made about 1.5 s
  after a clean Back exit, and none of 179 such relaunches without instant
  resume (the default) or 36 made later
  ([stability report](../benchmarks/navigation/results/2026-11-28-stability/README.md)).
  A person who relaunches an app the moment it closed can meet it; a restart
  clears it.
- Instant resume is opt-in (`"instantResume": true`): with it, Home pressed
  while the app is still loading left the resumed app hung or failing with
  `C04_FONT_TIMEOUT` in every try. Without it (the default), returning after
  Home is a cold start.
- Cold start: the starter takes about 5.6 s on the Ultra before React first
  renders, because Roku OS compiles the bundle (about 0.9 MB minified) at every
  launch (a Solid channel of 121 KB: about 0.5 s before `Main`). Shipping Hermes
  bytecode in store packages, or a smaller bundle (Yoga's prebuilt build is
  about a third of it), is the way to a faster start.

## Next performance work

Reusing the previous walk, layout and native plan for unchanged subtrees in a
structural commit is the largest remaining saving for list-heavy screens. It
touches placements, accessibility and scrolling, so it needs its own campaign.
