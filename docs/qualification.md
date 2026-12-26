# Packed-consumer lanes

This is maintainer tooling for the [package repository](https://github.com/react-native-roku/react-native-roku); its commands
run only in a clone of that repository. Consumer setup lives in
[getting-started.md](getting-started.md).

Unit tests run against the source tree. The packed-consumer lanes check what a
real consumer gets: they install the actual tarball into fresh projects outside
this repository and use only public exports. `pnpm check` packs once and runs
all six lanes against that tarball:

| Lane                | Script                          | What it checks                                                                         |
| ------------------- | ------------------------------- | -------------------------------------------------------------------------------------- |
| React consumer      | `qualify-consumer.mjs`          | Host rendering, lists, input, lifetimes through public exports                         |
| SDK consumer        | `qualify-sdk-consumer.mjs`      | A complete SDK channel build, SDK service wrappers, device-facts and raster transports |
| Browser development | `qualify-development.mjs`       | Edit, reload, syntax-error recovery and activation in Chromium (uses the SDK consumer) |
| Metro consumer      | `qualify-metro-consumer.mjs`    | Metro production and development builds                                                |
| Metro development   | `qualify-metro-development.mjs` | A generated Metro app: types, doctor, SDK build, reload                                |
| Fast Refresh        | `qualify-fast-refresh.mjs`      | State-preserving refresh, failure and recovery in Chromium                             |

## Check an existing archive

Follow [repository setup](maintenance.md#setup-and-checks). Set
`ROKU_TEST_CHROMIUM` to the browser executable if the harness cannot find it.
Choose a fresh output directory outside the temporary workspace and run all
six lanes in one invocation.

```sh
node scripts/qualify-package.mjs --archive=/absolute/runtime.tgz --output=/absolute/new-directory
```

The runner checks each proof against the archive's SHA-256. A successful run
writes `qualification.json` and a file inventory named `files.json`. Save the
printed `manifestSha256` with the run record. It identifies the inventory.
The separate `sha256` field identifies the archive.

The lanes share one temporary directory. The runner keeps the SDK consumer
installed through browser development, then retains a copy without
`node_modules`. It also retains the React consumer without its dependencies.
On success the temporary directory goes away. On failure, keep both the output
and the scratch path printed to stderr. Look for the failing script's log
in the output directory, for example `qualify-development.mjs.log`.

## Diagnose browser development

To isolate the browser lane, keep the SDK consumer alive across both
commands. Use a fresh diagnostic directory. The subshell limits the two
environment variables to this attempt.

```sh
(
  export ROKU_QUALIFY_ARCHIVE=/absolute/runtime.tgz
  export ROKU_QUALIFY_EVIDENCE_DIR=/absolute/new-diagnostic-directory
  node scripts/qualify-sdk-consumer.mjs --keep &&
    node scripts/qualify-development.mjs
)
```

The browser script reads `sdk-consumer-proof.json` and edits the installed
project at `consumer`. If the project is missing, repeat both commands with
`--keep` on the SDK step. Look for `development-proof.json` on success or
`development-failure-proof.json` if the browser exercise caught an error.
The SDK scratch directory stays on disk for inspection.

Use the [full run](#check-an-existing-archive) for a combined result.
Starting `--prepare-only`, individual lanes and `--seal-only` as separate
top-level commands gives each its own temporary directory. Even if you keep
the consumers, sealing checks that they belong to the current temporary tree.

## Verify a saved result

Use the original archive, recorded output directory and the `manifestSha256`
you saved when the run completed. Verification checks the recorded files,
the six proofs and the captured helpers and minimal example against the
checkout. It does not rerun the lanes.

```sh
node scripts/qualify-package.mjs --verify-only --archive=/absolute/runtime.tgz \
  --output=/absolute/recorded-directory --manifest-sha256=RECORDED_SHA256
```

## What the lanes do not prove

The lanes run on Node and Chromium. They do not prove firmware rendering, native
fonts, remote-control timing, codecs, secure storage or device memory. Set
`ROKU_HERMES_EXECUTABLE` to also execute the SDK observer program with a host
Hermes binary; without it the Hermes step is reported as not run. The SDK
service checks use synthetic native ports, so they don't prove native
encryption or durable storage across relaunches.

## Comparison with React Native Web

`node --test build/core-ui-fixture.test.mjs` is the fast check, included in
`check:fast`. It checks committed geometry, style removal, Pressable events and
cleanup using the shared fixture in `examples/minimal/src/coreUiFixture.tsx`.

`pnpm test:parity` renders the same fixture in the Roku Canvas preview and in
React Native Web, captures frames in Chromium, and compares named pixel probes.
The only non-zero tolerance is two color levels for alpha rounding. See the
[test guide](standalone-testing.md) for setup and timing.

## Physical Roku clipping

Run the [paired screenshot test](https://github.com/react-native-roku/react-native-roku/blob/HEAD/benchmarks/clipping/README.md) against a
build of the exact archive. A developer-mode Roku renders a rounded poster and
the same poster square; all four corners in three states must pass in two
captures each. An inconclusive result leaves the check open.

The older per-pixel JPEG diagnostic is still available:

```sh
node scripts/qualify-core-ui.mjs --native-stills NEW_OUTPUT STATE0.jpg STATE1.jpg STATE2.jpg
```

It compares developer-installer stills of the initial state and after one and
two Select presses, with a twelve-level RGB allowance for JPEG.
