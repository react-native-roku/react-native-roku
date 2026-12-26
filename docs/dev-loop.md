# The development loop

Start with a host test. To follow a focus change from a browser to a TV, use
[`examples/tv-reference`](../examples/tv-reference) for both. The app uses
local artwork and fixed timers in place of a server. Host tests and
[packed consumers](qualification.md) also exercise other fixtures.

Run everything from a checkout of the repository, with the Node version in
`.node-version` and pnpm 11.23.0 (`pnpm setup:repo` once). Times are from an Apple
M2 laptop with a warm pnpm store; hosted machines are slower.

| Loop               | Command                                       | What it tells you                                       | Time                                                                              |
| ------------------ | --------------------------------------------- | ------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Host tests         | `pnpm test`, or one file (below)              | The renderer does what the specs say, in memory         | 2 s a file; 40 s for all, on a busy machine                                       |
| Fast check         | `pnpm check:fast`                             | Tests plus formats, types, package and API checks       | 2.5 min on a busy machine (35 to 60 s idle)                                       |
| Browser preview    | `pnpm lab:dev --app=examples/tv-reference`    | How the app looks and moves, with live reload           | about 2 s to start, 0.6 s from save to reload                                     |
| Device journeys    | `pnpm lab:device --app=examples/tv-reference` | Focus moves to the right control, and how long it takes | 1.5 to 2 min (build 10 s, sideload and launch 20 s to 1 min, journeys 30 to 45 s) |
| Device smoke       | `pnpm test:device-smoke --zip=…`              | A channel installs, starts, takes keys and draws        | 1 to 2 min                                                                        |
| Everything, packed | `pnpm check`                                  | The published bytes work in clean consumers             | tens of minutes; give it the whole machine, its timing tests fail under load      |

Start at the top and go down only as far as the change needs. A device run is the
only thing that shows firmware behavior, but it is the slowest and the most shared,
so reproduce first in the preview and write the host test that pins the bug.

## 1. Host tests

Vitest discovers `src/**/*.test.ts` and `benchmarks/shelf/*.test.ts`. By default
`pnpm test` checks the Direct engine and runs the cases listed in
[the Planned manifest](../scripts/direct-test-planned-only.json) with the
Planned engine. It also runs Node tests for the build, CLI, lab and other tools.

```sh
pnpm exec vitest run src/react-native/focusEngine.test.ts   # one renderer test file
RNR_TEST_ENGINE=planned pnpm exec vitest run src/react-native/focusEngine.test.ts
pnpm exec vitest                                            # watch mode
node --test build/lab-journeys.test.mjs                     # one tool test file
pnpm test                                                   # repository test suite
pnpm check:fast                                             # before you hand a change over
```

The lab's own tests (`build/lab-*.test.mjs`) drive the journey runner, the report and
the comparison against a fake Roku, so they need no device. `build/tv-reference.test.mjs`
builds the reference app with the package CLI; it is the slowest test in `build/`
(about 10 s once the package declarations exist; the first build also writes them).

Host tests cannot show how a Roku lays out, draws or times anything. Use them to
pin a bug once you know it.

## 2. Browser preview

Use a dedicated example directory. `lab:dev` replaces matching entries in the
app's `node_modules` with links to this checkout, even for an app outside the
repository. To keep an installed consumer's own dependencies, use its
[development command](getting-started.md) instead.

```sh
pnpm lab:dev --app=examples/tv-reference
```

This links the app to this checkout's dependencies and starts the package's
development server at <http://127.0.0.1:9389> (`ROKU_DEV_PORT` changes the port). The
page is the Canvas preview of the same React tree the device runs. Saving a file in
the app **or in the renderer's `src/`** rebuilds and reloads the page (the server watches the
app; `lab:dev` also watches `src/` and touches the app's entry file); a compile error shows an overlay and keeps the last good
app. Use the arrow keys, Enter for Select and Escape for Back.

It shows layout, clipping, scrolling, focus order and the shape of the screens. It is
not a Roku: focus, text rasterization, image decoding and timing differ, so a preview
that looks right says nothing about the device.

If a renderer edit fails to reload, check the entry in `roku.config.json`.
`lab:dev` installs its extra watcher only if that file exists at startup.
For the TV reference the entry is `src/Entry.tsx`. Changes to renderer test
files and `.d.ts` declarations do not trigger the extra watcher.

## 3. Device

### Run the journeys

Put the Roku in developer mode ([setup](getting-started.md#sideload-and-debug-on-a-roku)) and run the
command through your device lock, so only one job drives the TV at a time:

```sh
# Set ROKU_HOST and ROKU_DEV_PASSWORD in the environment before running.
pnpm lab:device --app=examples/tv-reference                       # every journey
pnpm lab:device --app=examples/tv-reference --journey=open-back   # one journey (and what it requires)
pnpm lab:device --app=examples/tv-reference --compare=.local/lab-device/EARLIER   # against an earlier run
pnpm lab:device --app=examples/tv-reference --trace               # commits and native passes per key
pnpm lab:device --app=examples/tv-reference --dry-run             # build and check journeys, no device
pnpm lab:device --app=DIR --timeout-ms=120000                     # a large app: allow more time to sideload and first render
```

The default production build for a checkout example can replace packages in
its `node_modules` with links to the checkout and a copy of the renderer.
This also happens with `--dry-run`. Use `--zip=PATH` to skip the build.
You still need the app config and journeys. A dry run validates the selection
and creates the output directory, then exits without a device report. Give
the real run a fresh `--output` directory.

**Without `--rollback` the lab ZIP stays installed.** To restore the
developer channel, pass its matching ZIP without instant resume. See the
[rollback checks](standalone-testing.md#device-smoke). The lab takes the
lease, sideloads the app and waits for `RNR_HOST_READY` on a fresh launch.
It ends a channel with ECP and never sends Home.

For the reference app, the runner checks focus before each key. A mismatch
stops the journey before sending that key. Select requires an exact control
name. A media journey can also require advancing playback before Back.
The report goes to `.local/lab-device/<time>/` by default. Look for
`report.json`, `report.txt` and, if captured, `console.json`.

### Journeys are data

This pair from [the reference journeys](../examples/tv-reference/journeys.json)
can also run as a separate file. Save it as `.local/picker.json` and pass
`--journeys=.local/picker.json --journey=open-back` to `lab:device`.

```json
{
  "schema": "react-native-roku-journeys/v1",
  "journeys": {
    "pick-profile": {
      "start": "profile:0",
      "steps": [
        { "key": "Right", "expect": "profile:1", "label": "profile-move" },
        { "key": "Left", "expect": "profile:0", "label": "profile-move" },
        { "key": "Select", "expect": "card:0:0", "label": "enter-home", "timeoutMs": 10000 }
      ]
    },
    "open-back": {
      "requires": ["pick-profile"],
      "start": "card:0:0",
      "repeat": 3,
      "steps": [
        { "key": "Select", "expect": "detail:play", "label": "open" },
        { "wait": 1500, "expect": "detail:play" },
        { "key": "Back", "expect": "card:0:0", "label": "back" }
      ]
    }
  }
}
```

A control's name is its `nativeID`. `expect` is a name, a list of acceptable names, or
`{ "pattern": "^nav:" }`. `start` must be on screen when the journey begins; if it is
not, the journeys in `requires` run first (recorded as setup). `repeat` runs the steps
again and must end where they began. A `wait` step holds for that many milliseconds and
then checks that focus did not move. `from` names the control expected before a key
when the previous `expect` was a pattern; `timeoutMs` and `settleMs` adjust one step.
Steps with the same `label` are summarized together.

For apps that mount a loading screen before their focus targets, set
`startTimeoutMs` on the journey. The runner waits for its starting control or
a required setup journey's starting control before sending any key.

A playback journey can send Select or Play from an exact named control and use
`"expect": { "playback": "advancing" }`. The lab first checks that ECP reports a
closed player and verifies the opener still has focus. It then requires the dev
channel to stay active and samples with `state="play"` and `error="false"`.
Both elapsed time and position must advance by at least one second.
The next Back rechecks playback before sending the key. After focus
returns, a separate `{ "playback": "closed" }` step checks for `close`
or `none`. HDCP errors, including error 020, fail the journey.
See [the streaming starter](examples.md#check-playback-and-back-in-the-lab)
for a full run. The reported time for the opening key includes the
observation interval. Measuring first-frame time requires separate evidence.

The reference app runs these journeys in file order by default.

| Journey                   | Does                                                                                          |
| ------------------------- | --------------------------------------------------------------------------------------------- |
| `renderer-shapes`         | Picks the fourth profile, captures Home and detail, then returns to the picker                |
| `renderer-shapes-reentry` | Moves right and left on the picker after the text fixture                                     |
| `pick-profile`            | Moves across the profile cards, picks one, waits for Home's first row to arrive               |
| `open-back`               | Select on a card, wait for the detail screen's three data waves, Back to the hidden Home (3x) |
| `row-move`                | Six moves right along a row (the row scrolls), six back                                       |
| `row-cross`               | Three moves down through the rows (the page scrolls), three back up                           |
| `detail-modal`            | Opens the detail screen and its modal, moves inside it, closes it, goes Back                  |

To test reentry, request **both** journeys in order. On a fresh launch the
picker already has `profile:0`, so selecting only `renderer-shapes-reentry`
skips its prerequisite. To measure regular navigation from a fresh launch,
select only the timed journeys. Run each command in a separate session.

```sh
pnpm lab:device --app=examples/tv-reference --journey=renderer-shapes,renderer-shapes-reentry
pnpm lab:device --app=examples/tv-reference --journey=pick-profile,open-back,row-move,row-cross,detail-modal
```

For a screenshot, add a name like `"screenshot": "tight-labels"` to a `wait`
step with an exact focus expectation. The runner checks focus after the wait
and again after capture. Inspect the images listed in `report.json` against
the [visual checklist](../examples/tv-reference/README.md#text-and-late-home-focus).
Passing the focus checks alone cannot tell you whether the last word clipped.

For another example, supply `roku.config.json` and a `journeys.json` beside
it, or pass a separate file with `--journeys=FILE`. Give each named control
a `nativeID`. Use `--dry-run` first. It checks the journey definitions and
builds the example unless you provide a ZIP. It cannot confirm that the
controls actually receive focus on the device.

### Reading the report

`report.txt` is the summary. Use `report.json` to check `status`, `failures`,
`restoration` and the individual steps under `journeys[].detail`. A failed
step can disappear from the timing summary because only successful steps
with a numeric `ms` contribute to it.

For an existing ZIP, `build.profile` is `"given"` and `build.buildMs` is
`null`. Match `build.zipSha256` against the artifact you meant to test.
`build.commit` identifies the checkout running the lab. It cannot establish
which commit produced a supplied ZIP. `build.dirty` checks only `src`,
`examples`, `native` and `build`. Keep the original build record with the ZIP.

Here is an earlier summary from the reference app.

```text
Lab device report: TvReference (passed)
  build 5004b26a280e, commit 4f0a8902d
  device Ultra firmware 16.0.4
  launch to ready 4784 ms
  memory at start 4% used, 687996 KB available

step                              n   median     p95        max        vs previous
open-back: passed
  open                            3   998 ms     5736 ms    5736 ms    +102 ms (same)
  back                            3   1820 ms    2005 ms    2005 ms    -82 ms (same)
row-move: passed
  right                           6   90 ms      1469 ms    1469 ms    -3 ms (same)
  left                            6   476 ms     771 ms     771 ms     +210 ms (slower)
```

(A real run on a Roku Ultra, 1080p. These are the reference app's numbers on one
device, not a benchmark of the renderer.)

A focus step’s `ms` runs from sending the key through receiving the first
matching focus poll. This upper bound includes the query time. `lowMs`
uses the previous poll’s start, or zero for a match on the first poll.
`firstChange` records an intermediate change seen before the match. It
can be absent when focus moves straight to the expected control. These
times tell you when the tree reported focus. Frame timing needs a separate
measurement.

`--compare` matches steps by journey name and label. Use the same device,
firmware, polling interval and trace settings. A step is `slower` when
its median rises by at least 40 ms and reaches at least 1.25 times the
previous median. For a previous median of zero only the 40 ms test applies.
Inspect `comparison.rows` for `new` and `missing` steps too. Only `slower`
rows count toward `--fail-on-regression`. That option can return exit code 1
even when `report.status` is `"passed"`. A failed report always returns 1.

`--trace` compiles instrumentation into the renderer. With `--zip`, provide a ZIP built
with `perfTrace: true` or `RNR_PERF_TRACE=1`. The report counts React commits and layout
passes after each key. Its `costMs` field reports raster and font waits, Yoga execution,
synchronous key handling and lazy Metro factory execution. Overlapping intervals within
a category count once. Compare traced runs with other traced runs on the same firmware.

### Rules for a shared device

- `lab:device`, `test:device-smoke` and `benchmarks/navigation/lab.mjs` take the
  per-device lease in `ROKU_LEASE_DIR`, so two lab jobs never drive one Roku. Other
  tools can use the same Roku (a sideload script, a job queue). Name one lock file for
  all of them and the lab commands wait for it as well, and hold it while they run:
  `export RNR_DEVICE_LOCK=/path/to/roku.lock`, or put that path on the first line of
  `$ROKU_LEASE_DIR/external-lock` (default `~/.roku-leases/external-lock`). The lock is
  an OS file lock (`lockf` on macOS and BSD, `flock` on Linux), so it is released when
  the job ends or crashes, and any tool that takes the same file with `lockf` or
  `flock` excludes the lab and is excluded by it. A tool that already holds the lock
  and starts a lab command sets `RNR_DEVICE_LOCK_HELD` to the same path so the lab does
  not wait for its parent. Without a configured lock nothing changes; `--dry-run` and
  `--help` never wait.
- Leave the Roku the way you found it: pass `--rollback` with the channel that was
  installed, or restore it yourself afterwards. If the run is interrupted, a kept lease
  names the problem; check the device before deleting it.
- Perfetto tracing and instant-resume channels have device quirks; see
  [standalone testing](standalone-testing.md#device-campaigns).
- Longer measured campaigns (many launches, A/B against a control, Perfetto) stay in
  `benchmarks/navigation`; see [campaigns](campaigns.md).

## What each loop is for

| You are...                            | Use                                                  |
| ------------------------------------- | ---------------------------------------------------- |
| Fixing a layout or clipping bug       | Preview, then a host test                            |
| Changing focus, scroll or the engine  | Preview for shape, `lab:device` for timing and focus |
| Reducing a commit or native pass cost | `lab:device --trace`, compared with an earlier run   |
| Checking a build before a consumer    | `pnpm check`, then `lab:device` and the device smoke |
| Sure it works in an app of yours      | Add the screen shape to the reference app first      |

A bug that only an application found is a missing screen in the reference app. Add the
shape, a journey that shows it and, when it is fixed, a host test.

### Stable focus selectors in the lab

Set `"labFocus": "native"` in the app's `roku.config.json` for journeys that
use a control's testID, accessible label or visible text. The renderer reports
the first available name, then falls back to its native ID if the name is
missing or shared by other visible focusable controls. The lab verifies the
native focus ID against the device's UI tree before accepting the name.

For apps that implement focus through a spatial navigator and publish
`accessibilityState.selected` on the active accessible button, choose
`"labFocus": "selected-button"`. A journey stops when no button is selected,
multiple buttons are selected, or the channel has left the foreground.
Both modes require a ZIP built with the same setting and an available console.

## Measuring title navigation on the host

Run `pnpm bench:host` for counts on a recording SceneGraph. The workload mounts four catalog shelves, opens a title with episode controls, returns to the retained catalog, then repeats the open and Back. Each phase reports native field writes, raster draw requests, RGBA bytes requested from the draw transport, new font loads, layout passes, Yoga solves and React commits. The font engine supplies deterministic metrics and the raster transport records requests. React's profiling callback counts commits. Device timings come from the physical queue.

Use `pnpm bench:host --experiments=NAME --compare=GIT-REF` to run a candidate and reference against the same fixture and dependency graph. Deltas are candidate minus reference. The title proxy measures planned layout passes by default, and the reference always uses the planned engine. The JSON output includes the revision and working-tree state.

A runtime that implements a performance experiment registers its name in `build/performanceOptions.mjs`. Set `experiments` in `roku.config.json` or `RNR_EXPERIMENTS` in the build environment. Set `perfTrace: true` in the configuration or `RNR_PERF_TRACE=1` to log raster and font wait intervals, Yoga, synchronous key handling, Metro module execution and React commit markers. Intervals can overlap.
