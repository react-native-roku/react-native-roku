# Stable release checklist

This page lists what stands between the current branch and a stable release,
as of November 27, 2026. The version, npm dist-tags, release phase, tags and
publication are owner decisions; nothing here has been changed for them.

## Evidence on the release candidate

- Host: `pnpm check:fast` (1,417 unit tests, including seeded fuzzing of
  focus confirmation order, unmount timing and FlatList windows),
  `pnpm test:consumer`, and `pnpm release:prepare` with the API classification
  passing (64 exports: 9 stable, 36 experimental, 19 internal).
- A first-time-user walkthrough from the packed archive: `init`, install,
  `doctor`, `typecheck`, `build`, the development preview, and a screen
  written only from the docs (Pressable grid with `tvFocusPresentation`,
  FlatList, Image, navigation).
- Roku Ultra 4850X, firmware 16.0.4: device smoke, image catalog, settings,
  settings storage and the deep long route; shelf and holdout timing against
  the previous champion; the full-state Solid scorecard; and residency soaks of
  100 and 600 rounds (the hour-long one ended with flat memory and reclaimed
  SceneGraph nodes).
- The final head (`341c547`, after the last CLI changes) passed every device
  gate again; its smoke test needed a second try after the developer installer
  lost the upload's reply.
- The full `pnpm check`: every packed lane passed; the last lane (fast
  refresh) failed once when the disk ran out and passed when rerun alone.
  Results: [commit path report](../benchmarks/navigation/results/2026-11-27-commit-path/README.md).

## Decisions for the owner

1. **Version.** `build/release.mjs` treats any version from 1.0 as stable and
   then requires `phase: "qualified"` in `config/release.json` plus
   `release-evidence/device.json` naming the release commit and archive
   SHA-256. Below 1.0, a non-prerelease version (for example 0.3.0) publishes
   under `distTag` (`preview`).
2. **Dist-tags.** `config/release.json` has `distTag: "preview"` and
   `prereleaseDistTag: "next"`; `package.json` has `publishConfig.tag: "next"`,
   which `release:check` requires to match the version's tag. npm currently has
   `latest: 0.2.0-preview.3` and `preview: 0.2.0-preview.1`, and no `next`, so
   `npx react-native-roku@next` in README.md, docs/getting-started.md and
   docs/upgrading.md fails until something is published under `next`. For a
   stable release on `latest`, change `distTag`, `publishConfig.tag` and those
   commands (to the bare package name) together.
3. **Device evidence for 1.0.** Nothing in the repository writes
   `release-evidence/device.json`, and the file cannot be committed (it must
   name the commit that contains it) or left untracked (the tree must be
   clean). Either ignore `release-evidence/` in `.gitignore` and add a script
   that writes the file from the device checks of the exact archive (smoke,
   navigation journey, physical clipping check), or move the attestation into
   the release workflow's inputs as the clipping receipt already is.
4. **Wording and registry.** README.md ("Experimental … developer preview",
   "preview starter"), docs/maintenance.md and the license line ("MIT for the
   developer preview"), and docs/compatibility.md ("not device-qualified";
   `device: "pending"` in `compatibility/registry.json`) describe a preview.
   Update them in the same change as the phase.
5. **Changelog.** Turn "Unreleased" into `## [<version>] - <date>`;
   `release:prepare` requires the heading.
6. **Release steps** in [maintenance](maintenance.md#versions-and-releases):
   tag the reviewed commit, run `release.yml`, build the device app from that
   archive, pass the navigation journey and the physical clipping check, then
   stage and approve. The clipping check passed on a development pack of this
   branch (archive `e80b70ed`, all 24 corner observations); the receipt the
   workflow takes must come from the tagged release archive, so it has to be
   run again on that archive.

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
- Settings storage on the Ultra: after several channel exits in a row, the
  device sometimes stops answering after a relaunch; a reboot clears it. The
  saved values were correct in every run that reached the check.

## Next performance work

Reusing the previous walk, layout and native plan for unchanged subtrees in a
structural commit is the largest remaining saving for list-heavy screens. It
touches placements, accessibility and scrolling, so it needs its own campaign.
