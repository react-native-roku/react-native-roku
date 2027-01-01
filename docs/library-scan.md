# Library compatibility scan

**Check the renderer version first.** The [checked-in report](../compatibility/library-scan/REPORT.md)
records a December 1, 2026 run of `0.86.0-rc.1`. It predates the removal
of bundled adapters. For the 0.88 candidate see the
[library startup findings](library-support.md#does-not-load-yet).

The scanner builds a small app for each selected library. Read the
[result file](../compatibility/library-scan/results.json) in three steps.

1. Match `meta.rnr.version` and `meta.rnr.archiveSha256` to the renderer
   you want to test. Check `meta.bundler`, `meta.render.enabled` and
   `meta.complete`. A complete run covers the selected libraries, which
   can be a subset of the catalog.
2. Check each row's `class` and `reasonCode`. A successful bundle can
   still omit the library as unused (`not-bundled`).
3. Check `render.status` separately. A build can pass and then throw
   during startup. An `ok` means the test app committed on a Node
   recording host. A successful import leaves operations like opening
   a player or making a storage write untested.

The broad scan supplies no remote input or device evidence. Use the
operation probes below for supported interactions and check the
actual screen on a Roku before relying on it.

For example, in the [0.88 candidate startup checks](library-support.md#does-not-load-yet),
FlashList 2.3.3 had class `builds-pure-js` but threw when the app
loaded. Expo Video 58.0.14 produced a bundle too. Its class was
`fails-resolution` because the scan flagged a native lookup at import.
Both rows had `render.status` set to `throws`.

## Test a library before publishing

Use a reviewed local npm archive with one catalog library. The renderer
archive and library archive are separate inputs. This example exercises the
library's own storage binding without installing a companion.

```sh
pnpm scan:libraries --archive=runtime.tgz --only=@react-native-async-storage/async-storage --library-archive=storage.tgz --operations
```

Repeat with `--bundler=metro`. Check the version and digest under
`meta.libraryArchive` and the provider in the result. For a self-supplied
binding the provider must be the library itself. Omit `--operations` for
catalog libraries that only have a build and first-draw example. Use fresh
results. A library archive cannot be combined with a pair or a resumed run.
Even with lifecycle scripts disabled the host executes the bundled code.

## Check actual operations

Use a reviewed development pair containing `verified.json`, `renderer.tgz` and
`adapters.tgz`. Passing `--pair` explicitly trusts the exact local companion
version for these apps. Review the inputs first. The receipt checks archive
integrity and peer pins but cannot establish who supplied the files.

```sh
pnpm scan:libraries --operations --pair=/path/to/verified-pair
pnpm scan:libraries --operations --pair=/path/to/verified-pair --bundler=metro
pnpm scan:libraries --operations --only=zustand
```

Each paired scan builds two fresh consumers per library at the same version.
One omits the companion. The other installs it with exact trust. Neither
retries a failed import. The probes exercise these paths after first draw.

- Zustand vanilla subscribes, updates once, unsubscribes and updates again.
- AsyncStorage writes, reads, removes, reads a missing key and rejects an
  injected storage failure.
- Video verifies its surface, pause, resume, seek, failure before first frame,
  source replacement, a simulated end event and disposal.

The unadapted controls may fail at a browser-only storage write or a missing
Video surface. Unexpected failures, missing inputs, leaks and wrong providers
fail the paired scan. Without a pair, the scanner uses its catalog pins and
requires each selected operation to pass. Use a fresh run for each comparison.
The checks simulate host services. They cannot verify device persistence,
decoding or audible playback.

Read `REPORT.md` and `results.json` under `.local/library-scan/operations/<bundler>/`.
The JSON includes the selected source files, registrations, import audit,
steps, first failure and cleanup. These samples are separate from the broad
compatibility score.

## Run it

Run these commands from a renderer checkout. For a trial, choose an
unused output directory so you keep the checked-in report intact.
This example uses the same archive and selection for both frontends.

```sh
archive=/absolute/path/to/react-native-roku-VERSION.tgz
trial=$(mktemp -d)
pnpm scan:libraries --archive="$archive" --only=axios,zustand --out="$trial"
pnpm scan:libraries --archive="$archive" --only=axios,zustand --out="$trial" --bundler=metro
```

Use exact names from the [catalog](../compatibility/library-scan/libraries.json).
An unknown name stops the scan. A normal scan can exit successfully
with failed rows. Check the results even if the process exits zero.

Without `--out`, broad scans write into `compatibility/library-scan/`.
An `--only` scan defaults to `.local/library-scan/only/`. Another scan
in the same location can replace the corresponding output files.

```sh
pnpm scan:libraries                               # this checkout, all libraries, render on, about 25 min
pnpm scan:libraries --rnr=/path/to/checkout       # pack another checkout and scan it
pnpm scan:libraries --archive=react-native-roku-X.tgz
pnpm scan:libraries --only=axios,zustand          # a few; results go under .local/library-scan/only
pnpm scan:libraries --offline-render              # macOS denies network access during each render
pnpm scan:libraries --bundler=metro --top=30      # the 30 most downloaded, through the Metro frontend
pnpm scan:libraries --label=after --compare=compatibility/library-scan/results.json
```

Useful options: `--resume` (reuse finished rows from the same archive and scan mode),
`--max-minutes=N` (stop starting libraries after N minutes), `--min-free-gib=N`
(stop when the disk is nearly full; also `RNR_SCAN_MIN_FREE_GIB`), `--keep` (keep
scratch consumers), `--no-render` (build only), `--no-dev-warnings`, `--top=N` (the N most downloaded),
`--report-only` (rebuild `REPORT.md` from `results.json`).
Run `node scripts/library-scan.mjs --help` for all of them. A full scan takes about 25 minutes
and needs the network for installs. It writes a package store of
about 1 GiB under `.local/library-scan`, which it deletes when a full scan finishes, and each scratch
consumer is deleted after measuring it. The render step adds about 1 s per library to
a scan (two builds and two runs of a small app, no install). A Metro run installs the Metro tool
cohort once (its own store, `store-metro`, deleted at the end like the other) and builds more slowly:
plan on about 20 minutes and 1.5 GiB for 30 libraries. `--resume`, `--max-minutes`, `--min-free-gib`
and `--archive` apply to both kinds of run; their records are kept apart.

`--work=DIR` sets the location for scan records, archives and the default store. The base app and
each library consumer run in a fresh physical directory under the system temporary directory so
resolution cannot climb into a checkout surrounding `--work`. If the configured temporary
directory sits under a project, the scan tries `/tmp` on Unix and fails before installing if no
isolated location is available. The store and consumers share hardlinks on the same filesystem.
The scan copies packages across filesystems.

With `--keep` or `--keep-store`, the scan prints a link under `WORK/scratch/` to the retained
consumers or base install. Each run has its own directory. Remove its physical directory and link
when done. `--resume` uses the isolated records keyed by archive SHA-256, bundler and render mode.
Records written by the previous layout stay on disk and are outside that lookup.

Several scans can share one package store: `--store=DIR` (or `RNR_SCAN_STORE`) points at it. A shared
store is never pruned or deleted by the scan, so it keeps growing; delete it yourself when the work is
done, and give a Metro run its own, since its tool cohort is large.

`--rnr` packs that checkout, so to scan a merged integration run the scan from any checkout of this
script against a detached worktree of it: `node scripts/library-scan.mjs --rnr=/path/to/worktree`.

## What one library goes through

1. A scratch consumer app is generated: `react-native-roku` from the packed
   archive, React and the starter's pinned toolchain, the library at the version
   pinned in `libraries.json`, and the library's required peers that rnr does not adapt.
2. Packages install with `--ignore-scripts`: no lifecycle script of a downloaded
   package ever runs.
3. `src/App.tsx` imports the library the way its README shows, in a few lines.
4. The Roku frontend build (`prepareRokuProject`, the same code `react-native-roku build`
   runs before the SDK stage) bundles it in a child process. With `--bundler=metro` the
   consumer is a Metro app (`"bundler": "metro"`, the Metro tool cohort, a Babel config), built
   through the same function.
5. The bundled files are parsed to find calls that run when a module loads
   (`TurboModuleRegistry.getEnforcing`, `requireNativeComponent`, `requireNativeModule`, and the
   like). The package's files are read as text for platform-only (`.ios`/`.android`) files, native
   module names and Android or iOS code.
6. The render step (below) runs the build's output.
7. The result is classified and the scratch consumer is deleted.

## The render step

After a library builds, the scan loads the frontend build's own output, `application.mjs` (the
production profile: the bytes the SDK stage takes to the device), and mounts it as the device host
does: `mountApplication` with a `RecordingSceneGraph` (the host test runtime that the host tests
use), a fixed text metric, a viewport of 1280 by 720 and a web transport that always fails. It also gives the root the two ports a Roku host has and the host test runtime lacks, as in-memory fakes: a bitmap resource port (`textRaster.acquirePixels`, which runs the library's own rasteriser, so `react-native-svg` and `react-native-qrcode-svg` are judged on their code) and device services with a synchronous store (`react-native-mmkv`) and random bytes. The fakes keep no file, so the sandbox below is unchanged. It waits
for the first commit, lets effects and timers run for 250 ms, and checks that at least one native
node was committed and that nothing threw. The harness (`scripts/library-scan-harness.mjs`) is
bundled with the scanned runtime's own test host, so the render reflects the runtime under test.

Each run is its own Node process with a time limit (60 s) and Node's permission model: it can read
the scratch consumer and nothing else, and it cannot write files, start processes or load native
addons. Its environment contains `PATH` and `CI`. The default render uses the host network policy.
The app's fetch transport rejects requests. Direct socket access follows the host policy.

On macOS, `--offline-render` applies an OS sandbox that denies network access, including loopback,
to the production render, the development warning render and the baseline used to subtract runtime
warnings. The scan checks that it can apply this sandbox before installing packages. A host that
cannot apply it exits with an error. macOS also refuses nested sandboxing. Package acquisition
continues to use the configured registry with lifecycle scripts disabled. The render policy appears
in `meta.render.networkPolicy`, and `--resume` keeps separate records for each policy.

Per library the result records `render`: `ok`, `throws` (message and first stack frame, including
an error that reaches the root and an app that commits nothing), `timeout` (no first commit, or the
process hung), or `skipped` (no build, or a runtime without a host test runtime). The build class is
unchanged; render is a second dimension, shown beside it. With the default development-warnings pass
the scan also builds the development profile once and runs it, because only a development build
prints the `RNR_*` and `C0n_*` degradation warnings (`degraded` and `warnOnce`). `devWarnings` is the
number of distinct warnings (by code and message) and their codes.

A render can succeed with a registered binding, a fallback view or
an import that never reaches the native call. For example, a camera
button can draw without ever opening a camera. Node can also supply
globals missing on the device. Check the exact operation you need
before treating a library as usable.

## Stubs and the `native-at-import` rule

An unknown required module now throws during enforced lookup. Review top-level
native calls before relying on a successful bundle. The scan reads each
archive to detect older generic module stubs, view fallbacks, Expo modules
and Nitro objects. A detected fallback is a degraded build. A successful
host mount does not verify a feature on hardware.

## TV relevance and the headline

`tv` in `libraries.json` is a curated tier: 2 is used by most TV and media apps, 1 is common in them,
0 is general. The scan builds on it:

- **Weight** is how likely a TV app is to use the library: tv 2 is 3, tv 1 is 2, tv 0 is 1
  (`libraryWeight`). An entry may carry its own `weight`.
- **`phoneOnly: true`** marks a library with no use on a TV: camera, image picker, haptics, location,
  biometrics (local authentication), maps, the share sheet, push notifications, soft-keyboard and
  touch pickers, and screen orientation locks. `react-native-google-cast` stays a normal library
  because the curated list rates it tv 2.
- **Outcome** per library (`outcomeOf`): `fails` when the build fails or the render throws or hangs;
  `works` when it builds without degradation and renders; for a degraded build that renders,
  `stub-ok` if the library is phone-only (a graceful stub that builds and renders is the right answer
  on a TV) and `partial` otherwise (it loads and draws, but its own native part does nothing). A
  result with no render step is judged by its build class alone and counted as unverified.
- **The headline** is `sum(weight x credit) / sum(weight)` as a percentage, with credit 1 for `works`
  and `stub-ok`, 0.5 for `partial` and 0 for `fails`, together with plain counts of the four
  outcomes, how many phone-only libraries stub gracefully, and the same score for the libraries with
  tv 1 or 2. It is `summary.headline` in `results.json` and the first section of `REPORT.md`.

## Metro

`--bundler=metro` scans the same app through the Metro frontend, with the same classification and the
same render step on the Metro output (the development-warnings pass is off by default, because a
second Metro build is slow; `--dev-warnings` turns it on). Use `--top=30` for the most downloaded
libraries. Metro results are written to `results.metro.json` and `REPORT.metro.md` beside the esbuild
ones. When both files exist (either run can come first, or run `--report-only`), `results.json` gains
a `metro` entry for each library that has one (class, reason, render) and `REPORT.md` shows it in an
extra column and in a Metro section, with the libraries on which the two bundlers differ.

The merge matches library names even if the renderer archives differ.
Check `meta.metro.sameArchive` in the combined `results.json`. If it
is false, repeat both runs with the same tarball before attributing a
difference to Metro. Check the library versions and render policies too.

## Classes

- `builds-adapted` covers an adapter or an installed package with a
  native registration. Check the registration when identifying the provider.
- `builds-pure-js` covers the ordinary JavaScript path and the
  `not-bundled` case. In the latter the library was never exercised.
- `builds-degraded` can indicate an import covered by a stub, bundled
  native dependencies or an unguarded native lookup. Check the render
  and the operation before concluding which calls fail.
- `fails-resolution` includes unresolved imports and strong native
  lookups the static scan flags at module load. Check the recorded
  render before reporting an observed exception.
- `fails-other` covers failures such as installation errors, unsupported
  syntax or a build timeout.

Each result also records the error, the modules it needed (unresolved imports, adapters
used, native module and view names found in the package), whether the package has
platform-only files, native code or a `react-native` entry, and the import-time calls
found. A suggested fix is derived from the failure and from the curated `roku` note
kept with the library in `libraries.json`: `adapter-needed`, `covered-by-fallbacks`,
`graceful-stub`, `no-roku-equivalent`, `build-support` or `investigate`. The note is a
maintainer's judgment of what Roku can offer, not a measurement.

## Keeping the list current

`compatibility/library-scan/libraries.json` holds about 140 libraries chosen from
npm's public download counts, weighted toward what TV and media apps use (`tv` 2, 1, 0) and marked
`phoneOnly` where a TV has no use for them.
`node scripts/library-scan.mjs --refresh-data` updates downloads and pins each package to
the current version (except a package in the entry's `hold` list, such as nativewind 4's
Tailwind CSS 3); review the diff, then re-scan. An entry's `imports`, `body` and `jsx`
are spliced into the generated `App.tsx`; they must use what they import, or the bundler
drops the library and the result says `not-bundled`.

Re-scan and commit `results.json` and `REPORT.md` for each release candidate. Compare with
the previous scan using `--compare`; a library that moves to a worse class is a regression
to explain before release.

## Tests

`scripts/library-scan.test.mjs` covers the classifier (including the stub rule), the static
inspection, the scoring and the report on fixture packages, and runs the render harness under the
permission model on hand-made applications (ok, throw, empty, never commits, hangs), with no
network. It runs in `pnpm check:fast`.
