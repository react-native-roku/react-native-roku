# Contributing and maintaining compatibility

The project uses the [MIT License](LICENSE). See [maintenance](docs/maintenance.md)
for release qualification and the owner approval step.

Follow the [code of conduct](https://github.com/react-native-roku/react-native-roku/blob/66d27d644575e75d9e40aed748f336c8e4ed221f/CODE_OF_CONDUCT.md).
Use the [issue forms](https://github.com/react-native-roku/react-native-roku/issues/new/choose)
for bugs and compatibility requests. Include a [small reproduction](docs/getting-started.md#report-an-issue)
with public sample data. Report [security issues privately](https://github.com/react-native-roku/react-native-roku/blob/HEAD/SECURITY.md).

Use the [architecture guide](https://github.com/react-native-roku/react-native-roku/blob/66d27d644575e75d9e40aed748f336c8e4ed221f/docs/architecture.md)
to find the code that handles an import, a render or a remote key.
Use macOS or Linux. Windows fails the host OS check in `doctor`.
Use the pinned Node/pnpm versions and run `pnpm check`. That command validates
runtime and SDK types, host/build contracts, package hygiene, an independent
packed React consumer, a complete independent SDK example build, and a fresh
headless-browser edit/reload/error/recovery journey. Set `ROKU_TEST_CHROMIUM`
when Chrome/Chromium is not installed in a standard location. Examples
must not import a larger application's source or depend on its configuration.
Run the public fixtures against the packed package.

A change to a public prop, library adapter or device service should carry a
behavioral contract for the affected API, including cleanup/failure behavior.
Mark unsupported operations explicitly. Keep product routes, data/query policy,
focus topology, server behavior and feature composition out of this package.
Native code owns mechanics; applications own their product decisions.

Start with zero changes to other projects. Show the failing operation with the
original package. A shared React Native failure belongs here. An app or
community maintainer can provide a separate binding and its version checks.
Leave unowned operations unsupported. For a necessary upstream
fix, explain each changed file and why a local binding cannot solve it.
Keep platform-specific code opt-in for that project's maintainers.

The public alias manifest owns resolution; the public TypeScript config is
checked against it. Keep generic compatibility transforms in the package's build
plugin. Do not repair consumers by editing installed dependencies or creating
source-tree symlinks. Pinned upstream-source corrections must reject drift.

Treat React/reconciler and SDK versions as coordinated compatibility boundaries.
Before releasing a version, run package qualification and consuming-app tests,
then device qualification for rendering, input/focus, fonts, networking/storage,
video and sustained resource/performance behavior. CLI/Canvas success is not a
device claim. The old upstream Hermes CLI's Intl failure remains an explicit
partial result until the actual target runtime is qualified.

Publish immutable versions from the reviewed public source revision. During local development, consumers
can install content-addressed tarballs. No build/check command commits, pushes,
publishes or installs a channel.

## Writing commits and docs

Write for a reader who has not followed the work. Commit subjects say what
changed in ordinary words ("Fix wrapping when a word fits exactly at the line
edge", not "Preserve the admitted boundary owner"). Avoid project jargon such as
"retire", "admit", "attest" and "terminal evidence" in new commits, code
comments, error messages and docs. Keep commits focused: one behavior change
with its tests. Large measurement output does not belong in a code commit.

## Device performance work

Write a plan before spending device time and keep raw data out of git. See
[device campaigns](https://github.com/react-native-roku/react-native-roku/blob/HEAD/docs/campaigns.md).
