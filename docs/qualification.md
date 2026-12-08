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

To run the lanes against an existing archive:

```sh
node scripts/qualify-package.mjs --archive=/absolute/runtime.tgz --output=/absolute/new-directory
```

The runner records each lane's result against the archive's SHA-256 and writes
a combined `qualification.json`. It refuses to finish if any lane is missing,
failed, or ran against different bytes. Use a new output directory for each
attempt and keep failed attempts — they are useful evidence.

To run lanes one at a time (for example, to debug one lane):

```sh
node scripts/qualify-package.mjs --prepare-only --archive=/absolute/runtime.tgz --output=/absolute/new-directory
# then, with ROKU_QUALIFY_ARCHIVE and ROKU_QUALIFY_EVIDENCE_DIR set to those paths,
# run the scripts it prints, one at a time (development must follow the SDK lane)
node scripts/qualify-package.mjs --seal-only --archive=/absolute/runtime.tgz --output=/absolute/new-directory
```

To check a previously recorded result without rerunning it, pass the
`manifestSha256` printed at the end of the run:

```sh
node scripts/qualify-package.mjs --verify-only --archive=/absolute/runtime.tgz \
  --output=/absolute/recorded-directory --manifest-sha256=RECORDED_SHA256
```

Each lane runs in a temporary directory that is deleted on success and kept on
failure (see [maintenance](maintenance.md#setup-and-checks)). Completed lanes drop
their reinstallable `node_modules` before the next lane starts, so peak disk use
stays at roughly one consumer install.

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
