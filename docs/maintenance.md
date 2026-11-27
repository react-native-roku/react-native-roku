# Maintaining react-native-roku

This is an experimental package. Keep it independent of any application's
routes, server contracts, data policy and focus topology: the application owns
those decisions, and this package owns the renderer and the native mechanics.
The developer preview uses the MIT license.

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

`check:fast` runs on any machine with a checkout. Its package check also
validates `native/components` as a BrightScript project, so a missing function
or `onChange` callback fails before packing. `check` packs the package
once and runs the six packed-consumer lanes against that tarball (see
[qualification](qualification.md)). Each lane runs in a fresh temporary
directory that is deleted when the lane passes and kept, with its path printed,
when it fails. Lanes refuse to start with less than 2 GiB free; set
`RNR_QUALIFICATION_MIN_FREE_GIB` to change that, and pass `--keep` to keep a
passing lane's directory.

The browser lane deliberately introduces a syntax error and expects a compiler
error before recovering, so an error in its log is not by itself a failure.

The [test guide](standalone-testing.md) describes every test layer, what it
proves, and how long it takes.

## Continuous integration

`.github/workflows/ci.yml` runs `check:fast` and coverage on every pull request
and on pushes to the main branch. The nightly workflow runs the full `check` on
Linux and macOS. The device smoke workflow runs on a self-hosted runner that is
attached to a developer-mode Roku. A workflow file is not evidence that it
passed — link the run when you claim a remote result.

## Comparing renderer builds on the host

Run the catalog workload against a packed archive:

```sh
node scripts/host-performance.mjs --archive=/path/to/runtime.tgz --output=/path/to/new-directory
```

The runner installs the archive into a fresh consumer and checks that its
renderer files match the tarball. For physical-device workloads, see the
[navigation benchmarks](../benchmarks/navigation/README.md) and the rules for
[device campaigns](campaigns.md).

## Compatibility register

`compatibility/registry.json` records the adapter aliases, the reviewed upstream
versions, the exported API surface, the tests that cover each API, known limits,
and whether device testing is still pending. `check:compatibility` compares the
register with the real TypeScript exports. A new export starts as
`review-required`; write its behavior, failure and cleanup tests before changing
that status.

```sh
pnpm compatibility:refresh
pnpm check:compatibility
```

An exported type is not proof of a complete implementation. Partial adapters
and unsupported placeholders stay marked as such. Host tests cannot prove
firmware rendering, secure storage, decoding or native accessibility, so do not
mark an API device-tested without a device run on a build of the same commit.

The public `auditCompatibility` helper checks an application's literal imports,
members and JSX props against the register. Applications list their known gaps
with reasons and counts; never regenerate a gap list automatically.

`compatibility/public-api.json` classifies every export as stable, experimental
or internal. See [API stability](api-stability.md) for what each class promises.

## Optional Metro lanes

`pnpm test:metro`, `pnpm test:metro-development` and `pnpm test:fast-refresh`
install the packed archive into Metro-based consumers and check production
builds, development reload and Fast Refresh in Chromium. They run as part of
`pnpm check`. Set `ROKU_QUALIFY_ARCHIVE` to test an existing archive,
`ROKU_QUALIFY_EVIDENCE_DIR` to keep results in a specific directory, and
`ROKU_HERMES_EXECUTABLE` to execute output with a host Hermes binary (when unset,
the Hermes step is reported as not run). Browser results do not prove native
SDK reload behavior.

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

`config/toolchain.json` defines the accepted Node, pnpm and runtime versions.
React, react-reconciler and scheduler move together; all `@roku-sdk/*` packages
share one version. NativeWind/Tailwind and Yoga have their own upgrade groups.
Dependabot proposes grouped upgrades; review them, never auto-merge, and update
templates, adapters and the compatibility register in the same change.

## Versions and releases

Before 1.0, a breaking change to a stable export bumps the minor version, and
patch releases keep the documented behavior. Every build a consumer adopts gets
its own version (use prerelease versions such as `0.3.0-alpha.1` between
releases) and is packed from a clean, tagged commit:

```sh
pnpm release:prepare        # lists blockers; never publishes
pnpm release:check          # fails on a dirty tree, missing tag or stale metadata
git tag v<version>          # the owner tags the reviewed commit
```

The packed tarball records the source commit it was built from, and the
release script prints the tarball's SHA-256. Consumers that vendor tarballs
(such as Player) must refuse an archive whose recorded commit is missing or
dirty. Published versions are immutable. No maintenance command commits, tags,
pushes or publishes on its own.

The release workflow (`release.yml`) runs `pnpm check` on the tagged commit,
packs once, and publishes that exact tarball. Prerelease versions publish under
the `next` dist-tag. The first npm publication needs the owner to create the
protected `npm-release` environment and configure
[npm trusted publishing](https://docs.npmjs.com/trusted-publishers/).

## Device checks

The public Node device helper sends ECP requests, parses device observations and
takes developer-installer screenshots without putting passwords in command
arguments or reports. See [Roku ECP](https://developer.roku.com/dev/docs/external-control-api).
Use `pnpm test:device-smoke` for the automated smoke test and the
[navigation suite](../benchmarks/navigation/README.md) for performance work.
Supply device credentials through the environment and keep receipts outside
the checkout.
