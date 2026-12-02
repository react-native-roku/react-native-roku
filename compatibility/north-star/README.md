# North-star measurements

- `apps.json`: the open-source TV apps (URL, pinned commit, SPDX license, why).
- `<id>/roku.config.json`: the only file added to an app. `<id>/journeys.json`: its lab journeys.
- `REPORT.md`: the latest build and device results and the gaps they show.
- `player-roku-history.json`: dated counts of Roku-only code in Player.

## Release scoreboard

```sh
pnpm north-star:metric --player=../player --commit=HEAD --runtime=<runtime-commit>
```

Repeat `--commit` to compare Player revisions. The count reads Git trees, so
the current checkout and untracked files do not affect it. It includes tracked
`.roku.*` files, the physical lines of each `roku.config.json` and literal
`Platform.OS === "roku"` lines found by `git grep` in JS and TS. A suffix file is
counted once. Vendored files are excluded, and the number of config `modules`
overrides is reported separately. This is a line inventory, including tests and
configuration. The dated history below uses its earlier definition.

Host and TV totals use the same pinned app catalog. Host evidence can include
named storage fixtures, and JSON output also reports how many apps pass from
fresh storage. TV passes require one receipt for the pinned source and ZIP
with every registered journey passed. The JSON retains the outer device queue
verdict, which can include restoration. An app counts once per column.
Omit `--runtime` for a historical view across runtime revisions. Use `--json`
to retain the per-app source, runtime and receipt references. Repeat
`--host=FILE` and `--device=DIR|FILE` to supply the host rollups and device
journals, queues and reports for a release. Without explicit paths the tool
reads the Dec 1 host rollup and the workspace's test-later and burn device
records, including request-specific registrations beside their journals.
Launch snapshot requests use their sealed registration and the lab report
referenced by the recomputed device chunk.

The host rollup's `apps` rows carry `app`, `commit`, `framework` (the runtime
commit), `built`, the ZIP `sha256`, and the source check `sourceAfter` with
`head` and Git status lines in `modified`. `render`, `journeys`, and optional
named `scenarios` retain the actual north-star host outcomes.

## Dated Player history

Counting Player's Roku-only code (`node scripts/player-roku-metric.mjs --player=DIR`,
or `pnpm north-star:player -- --player=DIR`). Only files git tracks count, and nothing
under `vendor/`. A file counts once:

1. roku-suffixed: a basename with a `.roku.` part (`foo.roku.ts`, `foo.roku.test.ts`,
   `dev.roku.json`), each a place where Player forks for Roku;
2. tooling: a file under `apps/roku-react/`, or a file in any `scripts` or `tools`
   directory whose basename mentions "roku".

Gaps are the entries (and summed `allowedOccurrences`) of
`apps/roku-react/compatibility-gaps.json`. Lines are newline counts; binary files count
as files without lines. The script only reads the checkout and does not add a record
when the commit and counts equal the last one.

The `render` step mounts the built production application on RecordingSceneGraph
and reports its first commit, node count, elapsed host time, and errors. Set up
an OS profile that denies external network for builds and renders. Keep
dependency downloads separate from execution and disable lifecycle scripts.

A source-defined journey can use semantic test IDs, accessible labels, or text
with `labFocus` enabled in its Roku config. When the card data is dynamic,
`{"relative":"changed"}` after a direction requires a different focused control.
`{"relative":"start"}` requires returning to the control observed at the start
of this iteration. A Select precondition always requires an explicit name.

Run `pnpm north-star journey --app=<id>` after the production build to replay the
registered keys on its recording host. A fresh mount receives the configured
viewport, packaged font faces and remote key events. The result lists the
starting and observed selector for each step. A failed starting condition stops
the journey before any key is sent. The host uses approximate font metrics, an
offline transport and empty persistent storage, which can leave a server-backed
app on its setup screen.

Set `labFocus` in the app's Roku config to observe semantic selectors. The
`native` mode matches the committed control with the native focus report.
`selected-button` reads the single visibly selected accessible button.
`spatial-navigation` observes the focus and active-root state delivered by
react-tv-space-navigation to its public focusable view. Use the last mode when
inactive roots keep their own selected item. Omitting the setting preserves
the default native-ID device reader.

North-star renders and journeys remove Node’s native `structuredClone` before loading the production frontend. A channel must supply the runtime implementation it would use on the Roku.

For a journey that needs previously cached data, add a host storage fixture in
`<id>/host-fixtures/<name>.json` and pass `--host-fixture=<name>` to a single
app's `render` or `journey` command. The output names the fixture. The default
starts with empty storage. A fixture lists the device-service section and key
for each stored value. Use `value` for a raw string or `json` for serialized
application data. Inside JSON, `{"$mountTimeMs":true}` records the mount time
for a freshness timestamp. The fixture applies only to that host process.

Use `--journey=<name>` with a single app to replay a named journey. Repeat the
option to select several. For TomoTV's first launch, run
`pnpm north-star journey --app=tomotv --journey=welcome-add-account`.
Its Home journeys require a separately authenticated demo profile.

To reproduce Open Tarteel’s first launch, run `pnpm north-star journey --app=open-tarteel-tv --host-fixture=cold-catalog --journey=cold-catalog-navigation`. The empty registry and delayed replies exercise both upstream catalog adapters. The journey waits up to 120 seconds for a reciter card before sending Right. Left must restore the original card. The existing `top-navigation` journey checks a catalog that is already loaded.

The recording host serves JSON replies from an `http` fixture. Supply one object or an array of objects, each with an `origin`, its GET `routes`, and an optional `delayMs` for those replies. Other routes, origins and methods fail locally. A fixture can also define journeys specific to its initial state. Run TomoTV's library navigation with three local catalog folders using `pnpm north-star journey --app=tomotv --host-fixture=library-cards --journey=catalog-folder`. The production app runs unchanged, uses its normal Jellyfin requests, opens the first folder and returns to the same library card.

For the restored four-tab screen, run `pnpm north-star journey --app=tomotv --host-fixture=live-library-tabs --journey=four-tab-round-trip`. The delayed catalog advertises Live TV, which makes TomoTV remount its tab bar. Right must go from Home to Live TV, and Left must restore Home. A library card receiving focus fails the journey.
