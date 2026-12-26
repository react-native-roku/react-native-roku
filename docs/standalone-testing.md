# Standalone testing

Everything here runs from one checkout of the
[package repository](https://github.com/react-native-roku/react-native-roku), not from an app, with the Node version in `.node-version`,
pnpm 11.23.0 and public registry access. Device work also needs a
developer-mode Roku. Tests use package-owned screens, assets, expected results
and scoring code; nothing depends on a private application.

Use a clone with full Git history. The test runner checks the history of
`scripts/direct-test-planned-only.json` against an approved ancestor. If
`git merge-base --is-ancestor` fails before Vitest starts, check whether
the clone is shallow and whether your branch contains the revision named
in `scripts/check-direct-tests.mjs`.

```sh
pnpm install --frozen-lockfile
pnpm check:fast
```

## The test layers

The layers below go from fast and narrow to slow and close to a real TV. Each
one catches problems the layers above it cannot see, and none of them stands
in for the ones below it. Durations were measured on an Apple M2 laptop with a
warm pnpm store; hosted CI runners are usually slower.

| Layer                             | Command                                | Typical time                                                                                          | Runs in             |
| --------------------------------- | -------------------------------------- | ----------------------------------------------------------------------------------------------------- | ------------------- |
| Unit host tests                   | `pnpm test:coverage` (or `pnpm test`)  | 10 s                                                                                                  | fast CI             |
| Build tests                       | `node --test build/…` (or `pnpm test`) | 6 s                                                                                                   | fast CI             |
| Fast checks                       | `pnpm check:fast`                      | 35–60 s                                                                                               | fast CI             |
| Packed consumer and browser lanes | `pnpm check`                           | tens of minutes                                                                                       | nightly             |
| Parity with React Native Web      | `pnpm test:parity`                     | 35 s                                                                                                  | nightly             |
| Host performance trend            | `node scripts/host-performance.mjs …`  | 45 s, or 70 s with a base                                                                             | nightly             |
| Device smoke                      | `pnpm test:device-smoke --zip=…`       | about 1–2 min (estimate)                                                                              | manual, self-hosted |
| Device lab journeys               | `pnpm lab:device --app=…`              | see the [dev loop](https://github.com/react-native-roku/react-native-roku/blob/HEAD/docs/dev-loop.md) | by hand             |
| Device campaigns                  | `node benchmarks/navigation/lab.mjs …` | minutes to hours                                                                                      | by hand             |

Fast CI runs on pull requests and pushes to `main` and `standalone-main`.
It runs `pnpm check:fast` and then `pnpm test:coverage` as a separate step.

### Unit host tests

Vitest discovers `src/**/*.test.ts` and `benchmarks/shelf/*.test.ts`.
Host tests can use `RecordingSceneGraph`, synthetic native ports and fake timers.
By default, `pnpm test` runs cases on the direct engine except for the
planned cases in `scripts/direct-test-planned-only.json`. The runner checks
that each case ran on its assigned engine. A single Vitest invocation
uses one engine and skips that audit. To reproduce a planned failure,
set `RNR_TEST_ENGINE=planned` for the individual test run.

- **Proves:** the React renderer, layout, focus, input, text, media and service
  adapters behave as specified on the host, including cleanup and error paths.
- **Does not prove:** anything about real SceneGraph nodes, BrightScript,
  firmware timing or pixels.
- **Run:** `pnpm test` includes the Node tests below. `pnpm test:coverage`
  runs the planned Vitest suite and collects the direct runs as well.
  The merged V8 report produces `coverage/index.html`,
  `coverage/coverage-summary.json` and a text summary. Check the thresholds
  in `vitest.config.ts` against the merged totals.

The focus router (`native/components/RNRFocusRouter.brs`) cannot run on the
host. `FocusRouterModel` and `RoutedSceneGraph` in `src/testing/FocusRouterModel.ts`
model its behavior. Tests control the order of key presses and reports
to check how JavaScript responds. The build tests compile the BrightScript
and check its structure.
Neither says how the real component behaves on a device.

Coverage includes `.ts`, `.tsx`, `.mts` and `.mjs` under `src/` except tests,
declaration files and the original `src/layout/yogaAssembly.mjs` used to check
the inlined build.
`src/testing` is included on purpose: `RecordingSceneGraph` and the Canvas
preview are public exports. The Canvas preview's text entry and much of
`CanvasSceneGraph` show low unit coverage because the browser lanes exercise
them instead.

### Build tests

`pnpm test` runs `build/*.test.mjs`, `build/testing/node.test.mjs` and the
script and benchmark tests listed in `scripts/checked-commands.mjs`. Run
one file with `node --test build/dev.test.mjs`. For the standalone example
checks, run `node --test examples/hello-roku.test.mjs` and
`node --test examples/router-stack.test.mjs` separately. Run
`node --test examples/stream.test.mjs` to exercise the
[episode journey](https://github.com/react-native-roku/react-native-roku/blob/HEAD/docs/examples.md#check-playback-and-back-in-the-lab)
with a virtual clock.

- **Proves:** the CLI, project generator, esbuild and Metro adapters, the
  development server, release and compatibility checks, the device client and
  device smoke logic (against a fake Roku), the host benchmark comparison and
  the shape of the CI workflows.
- **Does not prove:** that an installed archive works in a separate project
  (see packed lanes) or anything on a device.
- **Writing them:** wait for a condition with a deadline instead of sleeping
  for a fixed time, drive polling code with `t.mock.timers` where possible, and
  remove every temporary directory with `t.after(() => rmSync(...))`.

`pnpm check:fast` adds formatting, both TypeScript configurations, package
contents, public exports and toolchain versions (`check:package`,
`check:compatibility`), source independence (`check:independence`) and the
offline navigation scorer regressions (`pnpm test:navigation`, Python 3.9+).
It also checks binding declarations, the React Native surface, the README
compatibility table and the planned and direct performance counters.
For a counter regression, [replay the title steps](https://github.com/react-native-roku/react-native-roku/blob/HEAD/docs/host-counters.md#replay-the-title-steps)
and check which comparison ran. The direct check in `check:fast` covers
six counters and includes the TV Reference journeys.

### Check a generated starter

To reproduce a nightly onboarding failure outside your checkout,
choose one input for the [starter check](https://github.com/react-native-roku/react-native-roku/blob/HEAD/scripts/check-starter.mjs).
Run the command from the repository root. The script creates the
app in a temporary directory.

```sh
node scripts/check-starter.mjs /absolute/runtime.tgz
```

For a registry run, replace the path with `rn-0.88` or `next`.
These are the two tags the script accepts. It checks that the generated
dependency matches the installed version. For an exact archive use
the `.tgz` path. That run checks that the default entry is `src/Catalog.tsx`.

Both paths install, run doctor, type-check and run `audit --strict`.
The script starts `pnpm dev`, waits for a ready `/__roku/status` and
checks for HTML at the preview URL. It appends a comment to the entry
and expects a later generation in the same session with zero failures.
It then restores the source, builds and tests `dist/roku-app.zip` with
`unzip`. A ready preview here doesn't establish that a card received
focus in a browser.

The archive run also generates the stream and settings configurations.
It copies each configuration into the installed demo, rebuilds and tests
the ZIP. Those extra builds reuse the demo's dependencies. The script
removes its temporary directory even on failure. Save the command output
or [create an app you can inspect](getting-started.md#test-a-specific-archive).

### Packed consumer and browser lanes

`pnpm check` runs `check:fast`, packs the package once and runs six lanes
against that exact archive in a temporary workspace. They cover the npm
consumer, the official SDK channel build, the browser development loop
(edit, compile error, fix, activation), the Metro consumer, Metro development
and Fast Refresh. Browser development reuses the SDK consumer. Follow
[exact-archive qualification](qualification.md) to check an existing tarball
and preserve the evidence.

- **Proves:** the packed bytes install from a clean project, type-check,
  build a channel ZIP with the pinned Roku SDK, and run in the Canvas preview
  in a real Chromium with live reload.
- **Does not prove:** device rendering, focus, performance or memory.
- **Needs:** Chromium (set `ROKU_TEST_CHROMIUM` for a non-standard path),
  `zip`/`unzip`, 2 GiB free disk (`RNR_QUALIFICATION_MIN_FREE_GIB` changes the
  minimum). A failed lane keeps its temporary directory and prints its path.

### Parity with React Native Web

`pnpm test:parity` packs the checkout, generates a Roku app from the archive
and a React Native Web 0.21.2 app, both rendering
`examples/minimal/src/coreUiFixture.tsx` at the same origin with the same
Inter font. It serves them on free loopback ports, captures three states of
each at 1920 × 1080 in Chromium, and scores named pixel probes for wrapping,
rounded clipping, image cover, stacking, focus outline and opacity, plus the
`Pressable` event order. It stops both servers when done.

- **Proves:** the Canvas preview and React Native Web agree on this fixture's
  layout, paint and press events.
- **Does not prove:** that a Roku draws the same pixels; use the device
  campaigns for that.
- **Run:** `pnpm test:parity` or
  `node scripts/qualify-core-ui.mjs --archive=FILE.tgz --output=NEW_DIR`.
  Needs Chromium, ffmpeg and registry access for the first install. Results
  (PNG frames and `core-ui.json`) go to `.local/parity/<time>` unless
  `--output` is given. Passing two URLs instead compares servers you started
  yourself, and `--native-stills` scores installer screenshots; see
  [Comparison with React Native Web](qualification.md#comparison-with-react-native-web).

[`benchmarks/parity/App.tsx`](https://github.com/react-native-roku/react-native-roku/blob/HEAD/benchmarks/parity/README.md)
is a larger scene for comparing a Roku with stock React Native by hand.

### Host performance trend

`scripts/host-performance.mjs` installs the packed archive into the shelf
benchmark consumer and times host work (mount, unmount, focus and style
updates, unchanged renders and list scrolling at three sizes) through a
synchronous in-memory scene graph.

```sh
pnpm pack --out "$RUN/runtime.tgz"
node scripts/host-performance.mjs --archive="$RUN/runtime.tgz" --output="$RUN/perf" \
  --timing-only --repeat=3 --baseline=benchmarks/host-baseline.json
# Or compare two archives in one job:
node scripts/host-performance.mjs --archive="$RUN/new.tgz" --base-archive="$RUN/old.tgz" \
  --output="$RUN/perf" --timing-only --repeat=3
```

- **Proves:** host-side renderer cost has not jumped. A metric fails when its
  median is more than 1.5 times the reference (`--threshold`) and also more
  than 0.1 ms slower (`--min-delta-ms`), which keeps tiny, noisy timings from
  failing the run. `--repeat` alternates base and candidate runs and keeps each
  metric's fastest median.
- **Does not prove:** anything about device frame times; the scene graph here
  is a JavaScript stand-in.
- **Output:** `trend.json` with every metric, ratio and status, plus the raw
  readings in `results/`. `node scripts/host-performance-trend.mjs NEW.json
OLD.json` compares two saved files.

`benchmarks/host-baseline.json` was measured on an Apple M2 with Node 24.18.1
and is only meaningful on similar hardware. CI compares this commit with the
commit from a day earlier in the same job (`--base-archive`) instead. Refresh
the baseline with `--write-baseline=benchmarks/host-baseline.json` on the same
machine after an intended change. Two same-archive runs with `--repeat=3`
differed by at most 1.26 times on any metric on the M2.

### Device smoke

`scripts/device-smoke.mjs` replaces the installed developer channel on a
local Roku. **Without `--rollback` the test channel stays installed.**
To restore the original, supply its matching ZIP. The runner rejects an
instant-resume rollback ZIP and checks the installed channel against the
rollback file before sideloading.

1. The runner reads `device-info` and takes the shared device lease.
   It checks for media activity in another app. A Home preview can continue
   until launch.
2. It connects to the BrightScript debug console on port 8085, sideloads
   through the developer installer and waits for the installed MD5 and size
   to match.
3. It stops the channel for a cold launch over ECP. Before sending keys,
   it waits for the channel in `query/active-app`, the first scene and
   a new `RNR_HOST_READY` console line. A line from the installer’s launch
   does not count.
4. It sends `Down,Select,Select` by default, checks that the channel is
   still in front and looks for each `--expect-text` in `query/app-ui`.
   It can take a screenshot even when that text check fails.
5. It compares the capture if you supplied `--reference`. Different image
   sizes fail. By default, a pixel differs when any RGB channel differs
   by more than 32 (`--channel-tolerance`). More than 1% differing pixels
   fails the comparison (`--tolerance=0.01`).
6. It checks retained console lines for errors such as `ROKU_HOST_ERROR`,
   `BRIGHTSCRIPT: ERROR` and the Micro Debugger.
7. It restores the rollback ZIP if supplied. It brings that channel back
   to the foreground only if the developer channel was active at the start.
   Otherwise it closes the developer channel. If restoration fails, it
   keeps the lease. Check the device before clearing the lease.

For the following smoke check, initialize the app with `--template=counter`
or set `entry` to `src/App.tsx` before building. The catalog has different
controls and cannot produce the counter assertion. From the renderer
checkout, point `COUNTER_ZIP` at the app’s built ZIP, `REFERENCE` at a
known-good screenshot and `ROLLBACK_ZIP` at the original developer channel.

```sh
# Set ROKU_HOST and ROKU_DEV_PASSWORD in the environment first.
pnpm test:device-smoke --zip="${COUNTER_ZIP:?}" --expect-text="Pressed 2 times" \
  --reference="${REFERENCE:?}" --rollback="${ROLLBACK_ZIP:?}"
```

Use a new `--output` directory or the default `.local/device-smoke/<time>`.
Start with `report.json`, especially `failures` and `restoration`. Check
`console.json` and the screenshot if captured. A same-size comparison adds
`difference.png` with differing pixels in magenta.

To collect a first reference, replace `--reference` with
`--write-reference=NEW_PATH`. **Use a fresh path.** The runner can overwrite
an existing image before it knows whether the run passed. Check the final
report and review the capture before using it as the reference for that
model and display resolution. Without a comparison, a passing run gives
no pixel agreement result.

`ROKU_LEASE_DIR` defaults to `~/.roku-leases`. Point it at the directory
every lab job shares. To share the
device with tools outside the lab, set `RNR_DEVICE_LOCK` (see the
[dev loop](https://github.com/react-native-roku/react-native-roku/blob/HEAD/docs/dev-loop.md#rules-for-a-shared-device)).
JPEG screenshots are decoded with ffmpeg.

- **Proves:** the example above checks installation, launch, the counter
  after the key sequence and agreement with the reference within tolerance
  on this device and firmware. Check `console.droppedLines` in the report
  for gaps in the console capture.
- **Does not prove:** timing, memory, long sessions, other models or
  accessibility.

`.github/workflows/device-smoke.yml` requires manual dispatch from protected
`main` in a private repository. It uses the `roku-lab` environment and a
self-hosted runner labelled `roku-lab`. It builds the counter template from the packed archive
with the package CLI (as in [getting started](getting-started.md)), then runs
the smoke. Set the `ROKU_HOST` and `ROKU_DEV_PASSWORD` secrets, and optionally
the `ROKU_LEASE_DIR`, `ROKU_SMOKE_REFERENCE` and `ROKU_ROLLBACK_ZIP` repository
variables (paths on the lab machine). A manual run can save a new reference.

### Device lab journeys

`pnpm lab:device --app=examples/tv-reference` builds the reference app
and checks the expected focus before and after each key. The lab shares
the smoke runner’s [lease and rollback checks](#device-smoke). It uses
ECP termination for cleanup. Without a rollback ZIP the lab app stays
installed. Follow the [dev loop](https://github.com/react-native-roku/react-native-roku/blob/HEAD/docs/dev-loop.md#run-the-journeys)
to check a journey file, run a specific ZIP and compare two reports.
For a supplied ZIP, match the report’s `build.zipSha256` to your build
record. The reported commit belongs to the checkout running the lab.

- **Proves:** the reference app's real screens move focus to the intended control, in
  the measured time, on that device, without console errors.
- **Does not prove:** pixels (use the smoke's screenshot), memory, long sessions or
  firmware other than the one the report names. Times come from polling ECP and are
  upper bounds with a resolution of tens of milliseconds.

### Device campaigns

Longer, measured device sessions use the navigation lab and the clipping test.
They take a rollback ZIP and the shared lease like the smoke, and keep raw
evidence for later scoring.

#### Qualify a candidate in one command

```sh
pnpm pack --out "$RUN/candidate.tgz"
node benchmarks/compare.mjs --candidate="$RUN/candidate.tgz" --control="$CONTROL_TGZ" \
  --rollback="$ROLLBACK_ZIP" --out="$RUN/qualification" --processor="$TRACE_PROCESSOR"
```

`compare.mjs` builds the fixtures, then runs, in one lab batch: the device
gates (starter smoke, image catalog, settings, saved settings across a cold
launch, the 64-card deep route), the focus A/B against the control (the shelf
eight times and the holdout FlatList four times, alternating C B B C), cold
starts of both starters and the video journey. `--skip=gates,ab,startup,video`
leaves steps out; without `--control` there is no A/B. It writes
`summary.json` and `summary.md`, with each step's time. A run that fails
because the Roku stopped starting channels is retried once after a reboot,
and the retry is listed.

- `benchmarks/fixtures.mjs RUNTIME.tgz OUT` builds the device fixtures at
  once and keeps only what device runs read (ZIPs and their input records),
  cached under `.local/fixture-cache` by archive and fixture sources.
- `benchmarks/startup.mjs OUT LAUNCHES label=zip …` compares cold starts from
  Home with Back exits: Roku's `AppLaunchComplete` and `AppLaunchChainComplete`
  beacons and `Main` to host ready (after the first React commit), from one
  console capture. A channel built with `RNR_STARTUP_TRACE=1` (the
  `hello-trace` fixture) also logs the host's startup phases.
- `benchmarks/bytecode.mjs IN.zip OUT.zip` compiles a built ZIP's program to
  Hermes bytecode with the SDK's `hermesc`, as `rk build --compile-ts` does.
  A developer channel cannot run the result ("Compiled hbc not permitted");
  it is the input for a beta channel.
- `benchmarks/media` holds the video journey; see its README.
- `pnpm test:benchmarks` runs the tests of these tools.

Perfetto tracing (`--rk`) stays enabled for the developer channel until the Roku
reboots; ECP has no request that turns it off. With tracing enabled and nothing
reading the trace, the seventh launch never runs `Main`, and the Roku starts no
channel until a reboot (reproduced twice in twenty launches; never with a
recording session open or with tracing off). `lab.mjs` therefore enables tracing
only for journeys that record their trace (`warm`, `holdout-timing`, the deep
routes and the other traced replays), and `compare.mjs` runs every untraced step
first and reboots after the traced ones. After tracing anything by hand, reboot
before launching untraced channels.

In a batch (`lab.mjs … --batch`) a fixture stays installed between launches and
uploads only when its ZIP changes; `lab.mjs restore ROLLBACK_ZIP OUT` reinstalls
the rollback once at the end and closes it rather than pressing Home. A rollback
built with instant resume is suspended by Home, and a sideload over a suspended
channel can leave the Roku unable to start anything until a reboot.

#### Prepare consumers from an archive

Set `RUN` to a new private directory first.

```sh
pnpm pack --out "$RUN/runtime.tgz"
node benchmarks/consumers/prepare.mjs "$RUN/runtime.tgz" "$RUN/catalog" catalog
node benchmarks/consumers/prepare.mjs "$RUN/runtime.tgz" "$RUN/images" images
node benchmarks/consumers/prepare.mjs "$RUN/runtime.tgz" "$RUN/settings" settings
```

Each consumer runs the initializer from the archive, installs its pinned
dependencies, type-checks and builds a ZIP. Its input record lists the archive,
ZIP, entry and lock hashes. To compare with full-title Solid, use
`ROKU_SHELF_WORKLOAD=catalog node benchmarks/shelf/prepare.mjs "$RUN/runtime.tgz" "$RUN/shelf" solid-full`.
The frozen 24-card React catalog and 48-row image holdout have their own
recipes in the
[navigation suite](https://github.com/react-native-roku/react-native-roku/blob/HEAD/benchmarks/navigation/README.md),
which also documents the
[Solid scorecard](https://github.com/react-native-roku/react-native-roku/blob/HEAD/benchmarks/navigation/README.md#reproduce-the-full-title-solid-scorecard).

#### Replay a host journey with device timing

`pnpm north-star journey --app=hoppix-tv --journey=explore --device-timing` sends physical press and release packets through the recording host's key handler. Focus writes and focus tables take a render-thread turn to arrive. The physical focus changes before its observer reaches JavaScript. A classic handler can receive a key only when it or a descendant has focus. The timed runner constructs the installed app runtime’s SDK root to read its initial focus claim. This also applies when replaying an older build with newer tooling.

Timed journeys check the declared start selector after the render harness settles. A journey with a delayed start can set its own bounded `startTimeoutMs` before sending the first key.

The default profile simulates a 50 ms tap, a first repeat at 450 ms, subsequent repeats every 90 ms, 32 ms for render writes and key delivery, and 75 ms for focus observations. Key delivery is timed from each simulated physical edge. A release already waiting when JavaScript becomes available keeps its place ahead of later timers. With the focus engine enabled, the simulated Select duration follows the configured hold even when the application blocks JavaScript. A long-press check receives confirmation only while that same press is still down. The JSON report includes the applied profile. These inputs exercise timing sensitivity. Use the device lab for hardware timings.

Pass `--device-timing=FILE` to override the profile in a JSON object. For example, `{"keyHoldMs":720,"focusSettleMs":180}` also sends the repeats for a held key. Set `repeatMode` to `"edges"` to replay an ECP keydown/keyup pair with the configured hold duration. Captures of held Select and Right on the Ultra contained just those two edges. The default `"cadence"` mode exercises repeated downs with `firstRepeatMs` and `repeatMs`. Use `renderLatencyMs` to change the bridge delay.

With a positive `rasterLatencyMs`, the host uses the installed runtime’s text and bitmap cache. Distinct native drawing, write and delete operations each occupy one simulated task turn. Concurrent requests for the same cached image share a reply. The default zero uses the immediate recording renderer. This input can reproduce focus changes while a library screen is still painting.

#### Run journeys on a device

Set `ROKU_BENCHMARK_HOST` to the device address and `ROKU_LEASE_DIR` to the
lock directory shared by **all** jobs using that device. Configure the SDK
developer login locally or set `ROKU_DEV_PASSWORD`. The runner needs an idle
channel whose installed digest and size match your rollback ZIP. Use the lab
idle channel (`node benchmarks/idle/build.mjs` writes `.local/lab-idle.zip`, a
plain SceneGraph channel that starts in a fraction of a second); install it
once with `lab.mjs restore`. The runner, the smoke and `compare.mjs` refuse a
rollback built with instant resume: Home suspends such a channel, and a
sideload over a suspended channel can leave the Roku unable to start anything
until it is power-cycled.
The runner locks the device by serial, checks the installed channel, launches
the fixture, restores the original and checks that media is idle. If
restoring fails it keeps the lock; check the installed digest and idle state
before deleting an abandoned lock. Keep raw results and credentials out of Git.

```sh
node benchmarks/navigation/lab.mjs images react "$RUN/images/fixture.zip" "$ROLLBACK_ZIP" "$RUN/gallery-device"
node benchmarks/navigation/lab.mjs settings react "$RUN/settings/fixture.zip" "$ROLLBACK_ZIP" "$RUN/settings-device"
node benchmarks/navigation/lab.mjs settings-storage react "$RUN/settings/fixture.zip" "$ROLLBACK_ZIP" "$RUN/settings-storage"
node benchmarks/navigation/lab.mjs deep-long react "$RUN/catalog/fixture.zip" "$ROLLBACK_ZIP" "$RUN/sustained" --rk "$PWD/node_modules/.bin/rk" --processor "$TRACE_PROCESSOR"
```

Set `TRACE_PROCESSOR` to a Perfetto trace processor executable. `--restore-dev`
brings the rollback channel to the foreground even when the run started on
Home. `--reboot-before` reboots the device once, under the same lease, before
installing the fixture. `ROKU_STARTUP_DIAGNOSTICS=1` collects startup console
diagnostics separately. Output directories must be new.

The `settings-storage` journey changes the fixture's saved preference through
a focused control, waits for the write, stops the channel, relaunches it and
checks the changed value and default focus. It then restores the original value
and checks it after a second cold launch.

Run `deep-window` for mounted row geometry, `deep-second` for rapid Down,
reversal and paced control, `deep-triple` for a following Select and
`deep-long` for nine directions. The long route checks Card 64 before Select,
opens its detail screen and checks restored focus, scroll offset and mounted
rows after Back. Marking, trace extraction and scoring commands are in the
navigation suite README.

The
[clipping test](https://github.com/react-native-roku/react-native-roku/blob/HEAD/benchmarks/clipping/README.md)
compares rounded and square corners in paired installer screenshots.

Benchmark changes with the same fixture, key schedule, SDK and display
settings. Run A/A comparisons for noise and fresh launches in both A/B orders.
Compare matched steps and per-launch medians, p95 and worst cases, and count
failures and missing results. A completed SDK swap is a device-clock
measurement; a visible frame needs separate display evidence.

## Continuous integration

- `.github/workflows/ci.yml` runs [fast CI](#the-test-layers) on Ubuntu
  with a 20-minute limit. Look for the `coverage` artifact.
- `.github/workflows/nightly.yml` checks [generated starters](#check-a-generated-starter)
  on Ubuntu and runs `pnpm check` on Ubuntu and macOS with Chrome.
  If a full check fails, look for
  `.local/ci-qualification/` and the retained scratch files in the
  corresponding `full-check-` artifact. Separate jobs compare host
  performance against an earlier commit and check core UI parity.
  You can also start this workflow by hand.
- `.github/workflows/device-smoke.yml` runs the [manual smoke](#device-smoke)
  on the lab runner.
- `.github/workflows/release.yml` handles release preparation and staging.
  See [maintenance](maintenance.md).

A workflow file is not a result. Link the run and its artifacts when you
report a remote pass.

## API coverage and evidence

The compatibility registry maps supported APIs to contracts and checked-in
tests; `node scripts/check-independence.mjs --coverage` lists the tests behind
each API. A test path shows how to reproduce a result; a release claim needs a
result for the selected archive and target.

| Area                                                | Package-owned exercises                                                                                                                 | Device evidence still needed                                                                                                                                    |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D-pad, focus, lists and scroll                      | Shelf, full-title Solid, cross-row and reversal bursts, missed focus, deep routes, Back and residency soak                              | Dispatch, apply and swap per key, with the correct destination, a single activation and restored offset.                                                        |
| Text, images and rendering                          | Wrapping titles, resize, image holdout, packaged gallery load, missing image, removal and remount, React Native Web parity              | Settled pixel crops, field lifetimes and clip bounds; the paired screenshot test for rounded clipping. First-visible latency is a separate display measurement. |
| Input, overlays and accessibility                   | Settings modal, editable field, preferred focus, accessible labels, dismissal and focus return, host text-input and accessibility tests | Text entry with a physical keyboard or dialog, and spoken focus.                                                                                                |
| Animation, surfaces, navigation, services and media | Registry-linked tests, public composed UI and SDK fixtures                                                                              | Per device and firmware: animation pacing, playback and speech.                                                                                                 |
| Developer experience                                | Packed initializer, clean builds, both bundlers, reload, public compatibility checks, device smoke                                      | Cold launch, lower-end hardware, memory, long sessions and failure recovery.                                                                                    |

## Direct engine parity

Vitest uses the direct engine by default. Set `RNR_TEST_ENGINE=planned` to
run a suite under the planned engine. The [coverage thresholds](#unit-host-tests)
apply to the merged results.

Run `pnpm test:direct --output=/path/to/test-matrix.json` for the full host
matrix. Without an output path it writes `.local/direct-test-matrix.json`.
Each file lists its pass and failure counts and the first failure message.
Tests tied to planned-engine internals are listed in `plannedOnly` and
excluded from the matrix counts. The checked-in list names the reason and,
for mixed files, the affected tests. These tests still run in the default
suite. The matrix command succeeds once it has written a valid report,
including when it records direct-engine test failures.

By default, `pnpm check:fast` and `pnpm check` run Vitest under both engines.
The cases named in `direct-test-planned-only.json` run under the planned
engine. Every other case runs under the direct engine. The check verifies that
each case ran exactly once under its assigned engine and rejects additions to
the planned-only manifest.
