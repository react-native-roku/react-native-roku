# Library compatibility scan

The scan measures how many popular React Native libraries an app can import and
build for Roku today. It is a release metric: the product goal is that an
established React Native app adds Roku and keeps its libraries. The latest
results are in [`compatibility/library-scan/REPORT.md`](../compatibility/library-scan/REPORT.md)
and `results.json` beside it.

What it proves: the library's JavaScript bundles with the Roku frontend build,
and a static read of the bundled files finds no top-level call that needs a
native module or view. What it does not prove: that the library works on a
Roku. Nothing is run, and nothing is installed on a device.

## Run it

```sh
pnpm scan:libraries                               # this checkout, all libraries, about 15 min
pnpm scan:libraries --rnr=/path/to/checkout       # pack another checkout and scan it
pnpm scan:libraries --archive=react-native-roku-X.tgz
pnpm scan:libraries --only=axios,zustand          # a few; results go under .local/library-scan/only
pnpm scan:libraries --label=after --compare=compatibility/library-scan/results.json
```

Useful options: `--resume` (continue an interrupted run of the same archive),
`--max-minutes=N` (stop starting libraries after N minutes), `--min-free-gib=N`
(stop when the disk is nearly full; also `RNR_SCAN_MIN_FREE_GIB`), `--keep` (keep
scratch consumers), `--report-only` (rebuild `REPORT.md` from `results.json`).
Run `node scripts/library-scan.mjs --help` for all of them. A full scan takes a few
minutes of CPU and needs the network for the first install; use `heavy` on a shared
machine. It writes a package store of about 1 GiB under `.local/library-scan`, which
it deletes when a full scan finishes, and each scratch consumer is deleted as soon as
its result is recorded.

## What one library goes through

1. A scratch consumer app is generated: `react-native-roku` from the packed
   archive, React and the starter's pinned toolchain, the library at the version
   pinned in `libraries.json`, and the library's required peers that rnr does not adapt.
2. Packages install with `--ignore-scripts`: no lifecycle script of a downloaded
   package ever runs.
3. `src/App.tsx` imports the library the way its README shows, in a few lines.
4. The Roku frontend build (`prepareRokuProject`, the same code `react-native-roku build`
   runs before the SDK stage) bundles it in a child process.
5. The bundled files are parsed, not executed, to find calls that run when a module
   loads (`TurboModuleRegistry.getEnforcing`, `requireNativeComponent`, `requireNativeModule`,
   and the like). The package's files are read as text for platform-only
   (`.ios`/`.android`) files, native module names and Android or iOS code.
6. The result is classified and the scratch consumer is deleted.

## Classes

| Class              | Meaning                                                                                        |
| ------------------ | ---------------------------------------------------------------------------------------------- |
| `builds-adapted`   | rnr has an adapter for the library (`compatibility/registry.json`)                             |
| `builds-pure-js`   | builds from the library's own JavaScript; no native code reached the bundle                    |
| `builds-degraded`  | builds, but bundles Android or iOS code; calls into it fail, with the build's warning          |
| `fails-resolution` | no build, or a throw on import: platform-only files, Node built-ins, a native module at import |
| `fails-other`      | no build for another reason: syntax the bundler cannot read, install failure, timeout          |

Each result also records the error, the modules it needed (unresolved imports, adapters
used, native module and view names found in the package), whether the package has
platform-only files, native code or a `react-native` entry, and the import-time calls
found. A suggested fix is derived from the failure and from the curated `roku` note
kept with the library in `libraries.json`: `adapter-needed`, `covered-by-fallbacks`,
`graceful-stub`, `no-roku-equivalent`, `build-support` or `investigate`. The note is a
maintainer's judgment of what Roku can offer, not a measurement.

## Keeping the list current

`compatibility/library-scan/libraries.json` holds about 140 libraries chosen from
npm's public download counts, weighted toward what TV and media apps use (`tv` 2, 1, 0).
`node scripts/library-scan.mjs --refresh-data` updates downloads and pins each package to
the current version; review the diff, then re-scan. An entry's `imports`, `body` and `jsx`
are spliced into the generated `App.tsx`; they must use what they import, or the bundler
drops the library and the result says `not-bundled`.

Re-scan and commit `results.json` and `REPORT.md` for each release candidate. Compare with
the previous scan using `--compare`; a library that moves to a worse class is a regression
to explain before release.

## Tests

`scripts/library-scan.test.mjs` covers the classifier, the static inspection and the
report on fixture packages, with no network. It runs in `pnpm check:fast`.
