# Maintaining react-native-roku

Keep this package independent of any application's
routes, server contracts, data policy and focus topology: the application owns
those decisions, and this package owns the renderer and the native mechanics.
The package uses the MIT license.

This guide is for working on the [package repository](https://github.com/react-native-roku/react-native-roku). Its commands
(`pnpm setup:repo`, `pnpm check`, `pnpm test:*`) exist only in a clone of that
repository, not in an app or the installed package. App setup is in
[getting started](getting-started.md).

## Setup and checks

Use the Node version in `.node-version` and pnpm from `packageManager`:

```sh
pnpm setup:repo     # install the frozen dependency graph and check the toolchain
pnpm run doctor     # report missing tools (Chromium, zip, SDK packages)
pnpm check:fast     # ~30 s: format, types, unit + build tests, package checks
pnpm check          # ~10-20 min: check:fast plus every packed-consumer lane
```

`setup:repo` does not install system software, change shell configuration,
touch a device or publish anything. Set `ROKU_TEST_CHROMIUM` when Chrome or
Chromium is not in a standard location.

`check:fast` needs only a macOS or Linux checkout, with no Roku. Its package check also
validates `native/components` as a BrightScript project, so a missing function
or `onChange` callback fails before packing. `check` packs the package
once and runs the six packed-consumer lanes against that tarball (see
[qualification](qualification.md)). Each lane runs in a fresh temporary
directory that is deleted when the lane passes and kept, with its path printed,
when it fails. Lanes refuse to start with less than 2 GiB free; set
`RNR_QUALIFICATION_MIN_FREE_GIB` to change that, and pass `--keep` to keep a
passing lane's directory. After a successful full check, the runner also removes
its generated `.local/package-check-<uuid>` directory. A failure prints its path
and keeps it for inspection. Use `pnpm check --keep` to retain it on success.
The runner preserves destinations you supply with `--archive` or `--output`.

The browser lane deliberately introduces a syntax error and expects a compiler
error before recovering, so an error in its log is not by itself a failure.

The [test guide](standalone-testing.md) describes every test layer, what it
proves, and how long it takes. The [dev loop](https://github.com/react-native-roku/react-native-roku/blob/HEAD/docs/dev-loop.md) is the one page to start from
when changing the renderer: host tests, the browser preview of a realistic TV app
(`examples/tv-reference`) and the device lab (`pnpm lab:device`), with the commands
and the time each takes.

## Continuous integration

`.github/workflows/ci.yml` runs `check:fast` and coverage on every pull request
and on pushes to the main branch. The nightly workflow runs the full `check` on
Linux and macOS. Device smoke requires manual dispatch from protected
main in a private mirror. Restrict the isolated, disposable lab runner to that
mirror and require approval on the roku-lab environment. Keep device secrets
in that environment and restrict access to screenshots and logs. A workflow file is not evidence that it
passed — link the run when you claim a remote result.

## Comparing renderer builds on the host

The [host work-counter gate](https://github.com/react-native-roku/react-native-roku/blob/HEAD/docs/host-counters.md) checks pinned startup, focus and
route journeys in every fast check.

Run the catalog workload against a packed archive:

```sh
node scripts/host-performance.mjs --archive=/path/to/runtime.tgz --output=/path/to/new-directory
```

The runner installs the archive into a fresh consumer and checks that its
renderer files match the tarball. For physical-device workloads, see the
[navigation benchmarks](https://github.com/react-native-roku/react-native-roku/blob/HEAD/benchmarks/navigation/README.md) and the rules for
[device campaigns](https://github.com/react-native-roku/react-native-roku/blob/HEAD/docs/campaigns.md).

## Library scan

The [Roku global inventory](https://github.com/react-native-roku/react-native-roku/blob/HEAD/build/rokuGlobals.json)
records the global types observed on the lab firmware before application shims.
The recording host and the browser preview hide host-only globals before
loading app code. The browser still supplies the preview’s canvas and network
transport outside the application bundle.

`pnpm scan:libraries` builds a tiny app for each of about 140 popular React Native
libraries and records whether it builds for Roku and whether the app loads and draws on the host runtime, with a weighted TV score. See [library scan](https://github.com/react-native-roku/react-native-roku/blob/HEAD/docs/library-scan.md).

## North-star apps

`pnpm north-star` builds unmodified open-source TV apps with this checkout.
See [`compatibility/north-star/README.md`](https://github.com/react-native-roku/react-native-roku/blob/HEAD/compatibility/north-star/README.md).

## Deciding whether a fix belongs in the renderer

Start with the smallest failing operation. If a React Native example without
the third-party package has the same failure, fix the shared behavior here
and keep the example as a regression test. A reusable device service belongs
here when its inputs and observations make sense without a particular
library or app.

Run the original import through the operation and cleanup first. When it
works, keep the test and leave the library alone. The renderer's public
registry contains React Native only. Keep third-party names, version checks
and API translation with the integration owner.

An app or community maintainer can supply the smallest missing binding
in a separate package. The library author can opt in. Without a maintainer,
document the unsupported operation. Adding a test or finding a new release
does not commit this project to supplying a port.
For example, the host reports playback position and releases its surface.
The Video binding converts that observation to the library's event format.
The app chooses when to show controls. Exercise platform behavior with small fixtures. Maintain library code outside the renderer.

See [maintaining library support](porting-a-library.md#maintaining-support-as-the-library-changes)
for upstream changes and [the adapters strategy](https://github.com/react-native-roku/adapters/blob/main/ARCHITECTURE.md)
for reviewing a replacement.

## Compatibility register

`compatibility/registry.json` records the adapter aliases, the reviewed upstream
versions, the exported API surface, the tests that cover each API, known limits,
and whether device testing is still pending. `check:compatibility` compares the
register with the real TypeScript exports. A new export starts as
`review-required`; write its behavior, failure and cleanup tests before changing
that status.

For `react-native`, consumers compare `version` with the package installed
under that import name. It matches `reactNativeTvosVersion`, the reviewed TV
fork. `reactNativeVersion` identifies the reviewed upstream React Native
release. `check:rn-surface` validates both pins against the extracted surfaces.

```sh
pnpm compatibility:refresh
pnpm check:compatibility
```

An API that ran in a recorded device journey names it in `deviceJourneys`, and
the top-level `deviceJourneys` map records the device, firmware and the reports
in the repository. That is evidence of use on one device, not a qualification.
Add a journey only after a run that passed, with its report committed.

A module leaves `device: "pending"` only through a module device record: a file
in `compatibility/device-records/` that names a release, its commit and archive,
and the result of each check a journey ran on a build of that archive. A
journey with `checks` (such as `adapter-tour`) maps each result on its screen to
the modules it covers. After a release, build the journey from the released
archive, run it, and write the record:

```sh
node benchmarks/consumers/prepare.mjs react-native-roku-X.tgz build-dir adapters
node benchmarks/navigation/lab.mjs adapters react build-dir/fixture.zip ROLLBACK.zip run-dir
pnpm release:device-record --evidence=device.json --archive=react-native-roku-X.tgz \
  --journey=adapter-tour,build-dir,run-dir
```

`device.json` is the release's device evidence (`pnpm release:device-evidence`).
The record is refused unless the archive is the one the evidence names, the
build came from that archive and the run used the same device. Modules whose
checks all passed then read `{"release": "X", "record": "compatibility/device-records/X.json"}`;
a module with a failed check goes back to `"pending"`. `check:compatibility`
rejects a module whose record is missing, of another release, or does not show
its checks passing. A record says the module's checks passed on that device
with that release; it does not cover what the checks do not exercise.

An exported type is not proof of a complete implementation. Partial adapters
and unsupported placeholders stay marked as such. Host tests cannot prove
firmware rendering, secure storage, decoding or native accessibility, so do not
mark an API device-tested without a device run on a build of the same commit.

The public `auditCompatibility` helper checks an application's literal imports,
members and JSX props against the register. Applications list their known gaps
with reasons and counts; never regenerate a gap list automatically.

`compatibility/public-api.json` classifies every export as stable, experimental
or internal, with its audience, contract document and a one-line summary.
[API stability](api-stability.md) explains what each class promises and how
deprecations work. An export without a classification, or a classification for
an export that no longer exists, fails package checks.

## Bundle size and module side effects

`package.json` declares `sideEffects`, so bundlers leave out the modules an app
does not use: the starter's program is about 640 KB, not the 712 KB it is with
every module of the `react-native` barrel. Only files listed there may do work
on import that something else relies on (today the Intl polyfill entry). A new
module that registers, patches a global or installs a polyfill when imported
must be added to the list, or a bundle can silently drop it. Code that every
app mounts (`mountApplication`, the root, the alert host) should not import
optional APIs; hand them over at first use instead, as `Alert.alert` does with
its dialog.

## Optional Metro lanes

`pnpm test:metro`, `pnpm test:metro-development` and `pnpm test:fast-refresh`
install the packed archive into Metro-based consumers and check production
builds, development reload and Fast Refresh in Chromium. They run as part of
`pnpm check`. Set `ROKU_QUALIFY_ARCHIVE` to test an existing archive,
`ROKU_QUALIFY_EVIDENCE_DIR` to keep results in a specific directory, and
`ROKU_HERMES_EXECUTABLE` to execute output with a host Hermes binary (when unset,
the Hermes step is reported as not run). Browser results do not prove native
SDK reload behavior.

## Build caches

Rebuilds skip work whose inputs have not changed. Each cache is content-addressed:
its key is the exact bytes and options a step read plus the versions of the tools
that ran it, so a changed input, option or tool looks in a different place and
misses. Caches are plain directories under the built project's
`node_modules/.cache/react-native-roku`, which is never committed:

| Directory       | Step                                                                        | Key                                                                                                                                        |
| --------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `sdk-transform` | The Roku SDK's per-file Babel compilation inside `rk build`                 | File bytes, file path, SDK build configuration, `@roku-sdk/tooling` version and source, installed dependency versions, Babel configuration |
| `metro`         | Metro's transformed modules (applications that pass a configuration object) | Metro's own key; the Roku transformer's part follows the transformer code, configuration and package manifest, not the rest of the package |
| `block-scoping` | `lowerBlockScoping` over the SDK output of `react-native-roku build`        | Output code and source map, path, `compact`, installed Babel versions                                                                      |

`auditCompatibility` and `buildSvgAtlas`-style steps in an application's own tooling can use the
same idea: pass `cache` (an object with `enabled`, `get(key)` and `put(key, data)`, such as
`createBuildCache` from `build/buildCache.mjs`) to `auditCompatibility` and each file's findings are
stored under its bytes, path, the audit's own source and the reviewed registry.

Each directory is limited to 768 MB and pruned least recently used first at the end of
a build. `RNR_BUILD_CACHE=off` disables every cache, `RNR_BUILD_CACHE=<directory>` moves
them, and `RNR_BUILD_CACHE_MAX_MB` changes the limit. A build with caches produces the
same files as one without; `build/*Cache*.test.mjs` and `build/transformerInputs.test.mjs`
cover the keys.

## Development server

The watch server builds one change at a time, coalesces rapid edits, and keeps
the last good app on screen when a build fails. Source directories use
recursive file events; configuration files are polled every 100 ms because an
atomic rename may not report the destination file. `/__roku/status` reports
recent build durations, failure counts and edit-to-ready time.

Metro development uses React Refresh at safe component boundaries. The esbuild
workflow uses a full page reload. Configuration, dependency, asset and font
changes always reload. `createRokuProjectDevServer` exposes the same lifecycle
to custom callers.

## Dependencies

`config/line.json` owns the React Native and TV versions, React, the reconciler,
Scheduler, Metro, the React Native build tools and the Expo SDK. Run
`pnpm line:set <version>` to update the checkout and `pnpm line:check` to see
every mismatch. Both commands run offline. Learn how to select the TV revision
and coordinated versions in the [line guide](https://github.com/react-native-roku/react-native-roku/blob/HEAD/docs/keeping-up-with-react-native.md#the-line-manifest).
The fast check includes `line:check`.

`config/toolchain.json` defines the accepted Node and pnpm versions and carries
the runtime pins used by the build.
React, react-reconciler and scheduler move together; all `@roku-sdk/*` packages
share one version. NativeWind/Tailwind have their own upgrade group. Yoga is
vendored as `src/layout/yogaAssembly.mjs` (source and checksum in NOTICE.md);
the layout code loads `src/layout/yogaAssembly.inlined.mjs`, which
`node scripts/derive-yoga.mjs` generates from it with fewer function calls for
Roku's interpreter, its asm functions at module level and its embind bindings
replaced by direct calls (`scripts/yogaFlatten.mjs` reads the registrations by
running the vendored build once). Upgrading Yoga means replacing the vendored
file, regenerating the derived one, and passing `yogaAssemblyInlined.test.ts`
(both lay out random trees identically), `build/yoga-flat.test.mjs` (the
method set, the other methods' answers, and the caps on code run when Yoga
loads and on the scopes around its functions; `node scripts/yogaFirstCalls.mjs`
prints the numbers), the layout property tests and the core UI parity lane.
Review grouped Dependabot upgrades manually. Update affected renderer
templates, tests and register entries together. Verify external bindings
against the packed renderer in their owning projects.
`babel-plugin-react-compiler` and `@babel/core` are runtime dependencies because
every esbuild build runs the React Compiler on the application's source; take a
new compiler version only after rebuilding and re-measuring the shelf fixture
with `reactCompiler` on and off.
Dependencies, development dependencies and the app template use exact
versions. React, the reconciler and Scheduler are renderer dependencies. When
an app already has React in the tested minor, the Roku bundler uses the app's
instance. For an app on another React minor, Roku uses the renderer's React and
reports the switch in `doctor` and `build`. The optional esbuild peer range
starts at the tested version. Package checks verify the exact renderer cohort.

## Versions and releases

The [stable release checklist](https://github.com/react-native-roku/react-native-roku/blob/HEAD/docs/stable-release.md) lists the checks and
evidence required for each release.

Versions follow React Native minors (see [versioning](versioning.md)):
`0.86.x` supports React Native 0.86 and `0.88.x` supports React Native 0.88. The
patch number is this package's own counter within the line. Within a
line a patch breaks no stable export and lists any experimental change in the
changelog; see [API stability](api-stability.md). Record changes in
`CHANGELOG.md`. Every build a consumer adopts gets its own version (use
prerelease versions such as `0.86.0-rc.2` or `0.86.1-next.0` between releases)
and is packed from a clean commit:

```sh
pnpm release:prepare     # lists blockers; never publishes; refuses a dirty tree
pnpm release:check       # fails on a dirty tree, missing tag, wrong dist-tag or stale metadata
pnpm release:snapshot    # packs a local alpha snapshot from a clean tree
git tag v<version>       # the owner tags the reviewed commit
pnpm release:pack        # packs a release; requires HEAD to carry v<version>
```

Every `pnpm pack` runs the `prepack` hook, which builds `dist/types` and writes
`provenance.json` (commit, `v<version>` tag if present, clean or dirty tree, and
pack mode) into the archive. `release:snapshot` and `release:pack` verify the
archive and print its SHA-256; pass `--out=FILE` to choose the path. Packs made
by the qualification lanes use development mode, which records the tree state
without refusing. Check any archive with
`node scripts/release.mjs --verify-archive=FILE --mode=release`. Consumers that
vendor tarballs must refuse an archive that does not come from
a clean, tagged commit. Published versions are immutable, and no maintenance
command commits, tags, pushes or publishes on its own.

The release workflow stages a stable RN release under its line tag, such as
`rn-0.88`. Published prereleases use only `next`. The owner moves `latest`
to the recommended stable release after approval. `npm stage publish` takes
one tag. `pnpm release:check` prints any additional policy tag as
`additionalDistTags`. `release:check` also
fails when the version's minor is not the React Native minor that
`compatibility/registry.json` reviews, or when that minor has no status ledger.
A stable version, or any version from 1.0, needs the device evidence of step 3; a
prerelease of a line does not. To release:

0. For the first stable version, run `pnpm release:stable <version>` from a clean
   checkout. It sets the version, `publishConfig.tag` (the line's tag by default)
   and the
   `qualified` phase, dates the changelog and updates the
   `react-native-roku@next` install commands in the docs. Commands already
   pinned to the reviewed RN line keep their tag. For a candidate
   (`pnpm release:stable 0.86.0-rc.1`) it sets the version and the `qualified`
   phase and dates the changelog, but keeps the `next` dist-tag and the install
   commands; a later candidate (`0.86.0-rc.2`) or the release itself (`0.86.0`)
   then follows from the prepared candidate. It accepts `0.<minor>.<patch>` only
   for the React Native minor that `compatibility/registry.json` reviews, and
   `1.0.0` or later. It refuses a dirty tree, an older version than the current
   one and a tree it has already prepared; it does not write device evidence,
   commit or tag. Review and commit its changes before step 1.
1. Tag the reviewed commit `v<version>` and dispatch `release.yml` on that tag
   with the inputs blank. The job runs `pnpm check` against one packed archive,
   checks its provenance, uploads the tarball and lane evidence as
   `release-candidate-<attempt>`, and verifies a fresh download of that upload
   by its immutable artifact ID and SHA-256. On any other ref it packs a
   snapshot that cannot be staged. Record the run ID, source commit and both
   SHA-256 values from the run summary. If the job fails, its log ends with the
   last lines of each failed lane.
2. Build the device app from that archive and pass the device checks (the
   navigation journey and the [physical clipping check](qualification.md#physical-roku-clipping)).
3. For a stable version (or any version from 1.0), `config/release.json` must have
   `phase: "qualified"` (committed before the tag; `release:stable` sets it) and
   you write the device evidence from the receipts of step 2, from a clean checkout of the tagged
   commit and with the archive that `release:pack` made from it:

   ```sh
   pnpm release:device-evidence --archive="$ARCHIVE" \
     --smoke="$RUN/smoke/report.json" --smoke-build="$RUN/clipping-build" \
     --journey="$RUN/images-build,$RUN/gallery-device" \
     --journey="$RUN/settings-build,$RUN/settings-device" \
     --clipping="$RUN/clipping-receipt.json"
   ```

   It refuses a dirty tree, an archive that was not packed from HEAD in
   release mode, and any receipt that failed, that names a different archive
   or that comes from a different device. It then writes
   `release-evidence/device.json` with the commit, the archive SHA-256, and the
   device model and firmware. The file names the commit it is written for, so
   git ignores `release-evidence/` and the file is never committed; write it
   again after any new commit or archive. The smoke ZIP and each journey must be
   built from the archive with `benchmarks/consumers/prepare.mjs`, because the
   smoke report records only its ZIP. A journey counts when it has a pass or
   fail result (images, settings, settings-storage, catalog and the deep
   routes); trace-only runs do not.

   Review the generated evidence against the original smoke, navigation and
   clipping results. For a stable release, use the approved release signer
   locally to seal the reviewed file with
   `gpg --armor --detach-sign release-evidence/device.json`. The signature
   attests to the review. Keep the private key off CI.

4. Dispatch the workflow again on the tag with `preparation-run`,
   `tarball-sha256`, `seal-sha256` and the `clipping-receipt`. For a stable
   version also pass the contents of `release-evidence/device.json` as
   `device-evidence` and its armored detached signature as `device-signature`, because the workflow checks out a clean tag and cannot see
   your local file. It verifies the run, both digests and the release-mode
   provenance, then stages the same tarball on npm without repacking.
5. Download the staged version in an empty directory, compare its SHA-256 with
   the reviewed tarball, and approve it with `npm stage approve <stage-id>`
   (2FA). See [npm staged publishing](https://docs.npmjs.com/staged-publishing/).
   Then apply any additional tags for that release. The owner decides when to
   move `latest` and when to deprecate superseded releases.

The first npm submission needs an approved public GitHub repository matching
`package.json` and the protected `npm-release` environment. For a new package
name, the owner supplies a stage-only npm token as `NPM_BOOTSTRAP_STAGE_TOKEN`;
once the package exists, configure
[npm trusted publishing](https://docs.npmjs.com/trusted-publishers/) and revoke
the token.

## Device checks

The public Node device helper sends ECP requests, parses device observations and
takes developer-installer screenshots without putting passwords in command
arguments or reports. Retail devices need not expose the privileged ECP
screenshot endpoint. See [Roku ECP](https://developer.roku.com/dev/docs/external-control-api).
Use `pnpm test:device-smoke` for the automated smoke test and the
[navigation suite](https://github.com/react-native-roku/react-native-roku/blob/HEAD/benchmarks/navigation/README.md) for performance work.
Supply device credentials through the environment and keep receipts outside
the checkout.

### Renderer checks

`pnpm test` exercises the renderer with the same registry the package ships.
`pnpm check:fast` also runs the planned and direct performance comparisons.

The installed consumer compares the entire shipped implementation against the
unpacked tarball and verifies the hashes of shipped sources against the
checkout.
