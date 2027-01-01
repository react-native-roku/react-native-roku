# Keeping up with React Native

The [line manifest](#the-line-manifest) and the
[upstream watch](#the-upstream-watch) are available now. The release and
automation proposals date from December 7, 2026. The
[decisions](#decisions-for-the-owner) at the end are open.

## Goal

React Native ships a new minor about every nine weeks. react-native-roku follows
it with one release line per minor (see [versioning](versioning.md)). This design
makes each new line routine:

- A stable `0.<minor>.0` within a week of the matching react-native-tvos release.
- A prerelease that applications can try while React Native is still in its
  release candidate period.
- The owner approves releases and makes a few decisions per line. Everything else
  is automatic, or a bounded task that a contributor or an agent can pick up.

## What the move from 0.86 to 0.88 showed

The first move between lines was done by hand with the tools described in the
[surface inventory](rn-surface.md). It is the baseline this design improves.

| Finding                                 | Detail                                                                                                                                                                                   |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| It started late                         | Work on the 0.88 line began 52 days after React Native 0.88.0, because 0.86.0 had to ship first.                                                                                         |
| It covered two minors at once           | 0.87 and 0.88 together flagged 471 classified ledger entries.                                                                                                                            |
| Most flags were noise                   | 377 of the 471 needed no change. 159 came from one type alias the extractor does not expand. Another 648 props had only moved to a different declaring interface.                        |
| The real API work was small             | 72 entries needed runtime work, 12 needed type changes and 10 were removed upstream.                                                                                                     |
| The line number is written by hand      | About 20 files name the React Native version: `package.json`, two config files, the registry, the README, seven docs, the example template, four source files and several tests.         |
| The costly changes were outside the API | React 19.3 changed 15 files of the renderer, and Metro's output needed five fixes in the build. Neither shows in a type diff. Both were found only when the new versions were installed. |
| A peer range missed stock apps          | 0.86.0-rc.6 could not be installed into a new React Native 0.86 app. The templates pin React 19.2.3 and the package required 19.2.8 or later.                                            |

## How react-native-tvos keeps up

react-native-tvos is the closest example: one maintainer, a TV platform, and a
release within days of every React Native release. Its
[README](https://github.com/react-native-tvos/react-native-tvos/blob/main/README.md)
and its
[agent guide](https://github.com/react-native-tvos/react-native-tvos/blob/main/AGENTS.tv.md)
describe the process.

- **It never ports a release.** Its `main` branch merges React Native's `main`
  about every 11 days (20 merges between May 6 and December 6, 2026). Each merge
  brings a small slice of upstream change. Breakage shows up as a merge conflict
  or a failing test within days of the upstream commit.
- **A line is a branch cut.** When React Native cuts `0.xx-stable`, the fork
  creates `tvos-v0.xx.0` from it with the TV commits on top. Fixes for that minor
  go to that branch.
- **A release is scripted.** A `release-<version>` branch starts the builds and
  the TV simulator smoke tests. The release script has a dry run.
- **The maintainer only approves.** Approving the staged npm packages, publishing
  the Maven artifacts and moving `latest` are the steps done by hand.
- **The process is written down for agents.** The agent guide lists the branches,
  the workflows and the release steps, and says which steps need the maintainer.

The release dates show the result. All dates are in 2026 and come from the npm
registry.

| React Native | First release candidate | Stable         | react-native-tvos stable | Days after |
| ------------ | ----------------------- | -------------- | ------------------------ | ---------: |
| 0.85         | March 4                 | April 7        | April 10                 |          3 |
| 0.86         | May 6                   | June 9         | June 13                  |          4 |
| 0.87         | July 8                  | August 11      | August 16                |          5 |
| 0.88         | September 8             | October 15     | October 17               |          2 |
| 0.89         | November 4              | not yet (rc.5) | not yet (0.89.0-0rc2)    |            |

The first release candidate comes about five weeks before the stable release.
Stable releases are about nine weeks apart.

## What carries over

react-native-roku is not a fork. It implements React Native's JavaScript API on
its own renderer, so there is no upstream code to merge and no merge conflict to
show what broke. Two things move with React Native instead:

- **The API surface**: exports, props and methods. The adapter layer in
  `src/react-native` follows it, and the [ledger](rn-surface.md) records the
  status of every item.
- **The versions the package is built with**: React, the reconciler, the
  scheduler, Metro and the Babel preset. The renderer and the build follow these.

| react-native-tvos                               | react-native-roku                                                                                           |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `main` merges upstream `main`                   | `main` follows React Native's `nightly` through a scheduled intake job                                      |
| Merge conflicts and tests show what broke       | A change feed shows it: API diff, host tests on the new versions, starter apps                              |
| `tvos-v0.xx.0` is cut from `0.xx-stable`        | `release/0.xx` is cut from `main` when React Native publishes `0.xx.0-rc.0`                                 |
| `release-<version>` branch, builds, smoke tests | The existing `release.yml`: prepare, stage, device evidence (see [stable release](stable-release.md))       |
| The maintainer approves                         | The owner tags, stages and approves, as today                                                               |
| An agent guide                                  | A section in `AGENTS.md` and in [maintenance](maintenance.md)                                               |
| The version `0.88.1-0` names the upstream patch | No change: the patch number stays react-native-roku's own, and the line manifest records the upstream patch |

## Design

The rule: never port a release. Take in upstream every week, so that a new line
is a branch cut and a release is a qualification run.

```text
React Native    nightly ............ rc.0 ... rc.N ... 0.N.0 ..... 0.N.1
this package    weekly intake        cut      intake   0.N.0       check only
                on main              release/0.N       after the
                                     0.N.0-rc.1        fork's stable
```

### The line manifest

[config/line.json](../config/line.json) records the versions the checkout
follows. On an intake branch, run `pnpm line:set <react-native version>`.
For example, to try a patch and then check all its references, run

```sh
pnpm line:set 0.88.2
pnpm line:check
```

The command works offline. For a new stable version it proposes the same
version of the React Native tools and revision `-0` of the TV fork. Verify
that both exist first. Pass `--tvos` to select another revision on the line
and `--tooling` to select another tools patch. A new prerelease line needs
an explicit fork version, for example
`pnpm line:set 0.89.0-rc.5 --tvos 0.89.0-0rc2`. If no fork exists, compare
surfaces with `--no-tvos` before adopting the line.

Other versions stay pinned unless you provide `--react`, `--reconciler`,
`--react-types`, `--scheduler`, `--metro` or `--expo` (an SDK number). Review
the React group together. The renderer depends on React directly. The build selects an app's
React when its minor matches. Node, pnpm, the Roku SDK and esbuild remain in
`config/toolchain.json`.

The target table in `scripts/lineManifest.mjs` marks the exact values in
package and release metadata, the registry, the toolchain, the runtime, the
starter, tests, CI and guides. The renderer keeps its own patch and prerelease
suffix. Release preparation still owns promotion and the choice of `latest`.
The setter checks every marker before writing files. A missing or duplicate
marker needs review. The same table drives `line:check` in `check:fast`,
which prints mismatches with file and line. Add a marker for each new pin.
The check also reads every `package.json` and `package.template.json`: a pin of
React, the reconciler, Scheduler, Metro or a React Native package that differs
from the line fails it, unless `otherLines` in the same script lists the file
with its reason. Older lines, release notes, device records and generated
reports keep their original versions.

Review the diff, refresh the dependency lock and follow the
[surface and ledger steps](rn-surface.md#adopting-a-new-react-native-minor).
Refresh generated docs with `pnpm compat:docs` and qualify the new versions.
The setter makes no network requests and runs no installs, builds or releases.

### Loop 1: intake, every week

Intake is a scheduled job. It also runs when npm shows a new React Native
release candidate, stable release or patch, or a new react-native-tvos release.

1. Compare the npm dist-tags of `react-native` and `react-native-tvos` with the
   manifest. Stop when nothing is new.
2. On a branch `intake/<date>`, run `line:set` with the newest nightly and
   install.
3. Regenerate the surface, diff it against the previous intake, and carry the
   ledger forward for every item that did not change.
4. Run `check:fast`, the consumer and development lanes, the `tv-reference` host
   journeys and the starter apps.
5. Write the intake report: a work list in which every item has one class.
6. When everything passes and nothing needs a decision, merge the branch. If
   not, the work list goes to a contributor or an agent, and `main` stays on the
   last versions that passed.

Intake changes only the manifest and generated files. Fixes are ordinary
commits, reviewed like any other.

| Class of item    | Who handles it                                                                    |
| ---------------- | --------------------------------------------------------------------------------- |
| No change        | Carried forward automatically                                                     |
| Types only       | A contributor or an agent                                                         |
| Runtime work     | A contributor or an agent                                                         |
| New upstream     | A contributor or an agent classifies it: supported, partial, no-op, unsupported   |
| Removed upstream | The owner decides when it means dropping something applications use               |
| Toolchain        | A failing host or build test on the new React or Metro: a contributor or an agent |
| Behavior         | A changed default with no type change: someone reads it and decides               |

The size of one intake is small. The 94 real API items of the last move were
spread over about 18 weeks of upstream work, which is about five a week. A new
React or a new Metro arrives now and then on top of that.

Nightly builds can be broken for reasons that have nothing to do with Roku. Each
starter app is therefore also built without react-native-roku as a control. When
the control fails, the intake is recorded as an upstream failure and tried again
with the next nightly.

react-native-tvos publishes no nightly build. TV-only items are the ones the
fork adds to the React Native version it is based on. They are computed at each
fork release or prerelease and carried forward in between.

### The change feed

These checks do the job that merge conflicts do for a fork. Each produces work
list items.

| Signal           | What it catches                                                  | State                                                                                  |
| ---------------- | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| API diff         | Added, removed and changed exports, props and methods            | Exists (`compat:surface`, `compat:diff`, `compat:ledger`); needs to be quieter         |
| Host tests       | Renderer changes a new React, reconciler or scheduler requires   | Exists; needs to run against the new versions                                          |
| Build tests      | Changes in Metro's output and in the Babel preset                | Exists (`test:development` and the build tests); needs to run against the new versions |
| Feature flags    | Defaults React Native changed without changing a type            | New: diff the flag defaults of the two versions and list them                          |
| Private imports  | Internal React Native files that libraries import and that moved | New: check every mapped path against the new package                                   |
| Starter apps     | Whether a new app installs, builds and renders with this package | Partly exists; needs the control build and screenshots                                 |
| Library adapters | Whether each adapted library has a version for the new line      | Exists as the [library scan](library-scan.md); rerun when a line is cut                |

Making the API diff quieter means two changes. Expand type aliases before
comparing, and treat a prop that moved to another declaring interface as
unchanged when its resolved type is the same. With both, the last move would
have listed about 94 items, not 471.

The starter apps are the React Native template, the react-native-tvos template
and the Expo template of the matching SDK. The React peer range in
`package.json` is computed from the React versions these templates pin, so the
package always installs into a new app.

### Loop 2: cutting a line, about every nine weeks

1. React Native publishes `0.N.0-rc.0`.
2. `pnpm line:cut 0.N` creates `release/0.N` from the last intake that passed,
   sets the manifest to the release candidate, sets the version to `0.N.0-rc.1`
   and starts the changelog section. `main` moves on to the nightlies of the next
   minor.
3. During the release candidate weeks, intake runs on `release/0.N` for each new
   candidate, and for the fork's prerelease when it appears. Device runs happen
   on this branch. Prereleases `0.N.0-rc.x` go to the `next` and `rn-0.N`
   dist-tags when the owner approves them.
4. React Native publishes `0.N.0`. The manifest takes the stable version.
5. react-native-tvos publishes `0.N.0-0`, two to five days later. The manifest
   takes it, the device evidence is collected, and `pnpm release:stable 0.N.0`
   prepares the release. The owner tags, stages and approves, and decides whether
   `latest` moves.

The target is a stable release at most seven days after the fork's.

### Loop 3: keeping a line current

- **React Native patches.** Intake runs on each supported line for every patch,
  such as 0.88.2. A patch rarely changes the API, so the run usually passes and
  only the manifest changes. The package's own patch number is separate, so no
  release is needed unless something has to be fixed.
- **Fixes.** A fix lands on `main`. `pnpm line:backport <commit> 0.N`
  cherry-picks it to the line and runs `check:fast` there.
- **CI.** The push and nightly workflows run on every supported `release/*`
  branch.
- **End of support.** When a line stops getting patches, the README and the
  [compatibility matrix](compatibility-matrix.md) say so.

### Status

`pnpm line:status` prints one table. It is the place to look before asking what
is left.

```text
line   pinned            newest upstream    open items   checks   device evidence   last release
main   0.90.0-nightly…   0.90.0-nightly…    3            pass     not needed        none
0.89   0.89.0-rc.5       0.89.0-rc.5        1            pass     2 of 3 runs       0.89.0-rc.2
0.88   0.88.1            0.88.2             0            pass     complete          0.88.1
```

### Who does what

| Step                          | Automatic                 | Contributor or agent      | Owner                            |
| ----------------------------- | ------------------------- | ------------------------- | -------------------------------- |
| Weekly intake                 | Runs and reports          |                           |                                  |
| Unchanged API items           | Carried forward           |                           |                                  |
| New and changed API items     |                           | Classifies and implements | Decides on dropped support       |
| Failing tests on new versions |                           | Fixes                     |                                  |
| Cutting a line                | `line:cut`                | Runs it                   |                                  |
| Prereleases                   | Prepared by `release.yml` |                           | Tags, stages, approves           |
| Device evidence               | Runs on the lab devices   | Reads the results         |                                  |
| Stable release                | Prepared by `release.yml` |                           | Tags, stages, approves, `latest` |
| Backports                     | Cherry-pick and check     | Resolves conflicts        |                                  |

## What it needs to run

- **Intake needs no device.** It needs a build machine for about the time of one
  full check, once a week and on each upstream release. Run it at night.
- **A line needs device time** during the release candidate weeks: the journeys
  on every supported device class, and the long memory runs before the stable
  release. Reserve that time, so release evidence does not wait behind daily
  development.
- **The lab has to run unattended.** Devices wake, take a build, run it and
  return to a known state without a person. See
  [standalone testing](standalone-testing.md).

## The upstream watch

The watch compares the latest `@roku-sdk/tooling` release with the pinned
version in `config/toolchain.json`. A new result identifies the whole
`@roku-sdk` group for qualification.

This part exists. `pnpm line:watch` compares the versions a checkout follows
with what npm has and prints what is new:

- a patch of the followed line, from React Native or from react-native-tvos;
- a release candidate of a newer minor, and a newer stable minor with no line
  here;
- for each of those, whether React and Metro move with it, which is what tells
  renderer and build work apart from API work;
- a new React release, and the React Native version new Expo apps start on.

It reads the followed versions from `config/line.json` and the Roku SDK from
`config/toolchain.json`. For an older checkout without a manifest it reads the
registry and toolchain instead. It reads npm's dist-tags
and single-version manifests only. It installs nothing, runs nothing from npm
and changes nothing in the checkout. `--root <checkout>` reports on another
checkout, and `--json` prints the whole result.

`.github/workflows/upstream-watch.yml` runs it once a day on the public
repository. When something is new, it opens one issue labelled `upstream`, and
it updates and comments on that issue only when the list changes. When the line
is in step again, it closes the issue. A scheduled workflow runs from the
default branch only, so the watch starts once this file is on `main`.

The watch is the trigger for the loops above. It does not yet generate the
surface or the diff; that is step 3 below.

## Order of work

Each step is useful on its own.

1. The manifest, `line:set` and `line:check` are available.
2. `line:status`.
3. Intake against `nightly` in report-only mode, using the commands that exist.
4. The quieter API diff.
5. Starter apps with the control build and screenshots, and the computed React
   peer range.
6. `line:cut`, `line:backport`, and CI on the `release/*` branches.
7. The feature flag and private import checks.
8. The process written into `AGENTS.md` and [maintenance](maintenance.md). After
   that, intake may merge its own branch when everything passes.

Steps 1 to 3 have to be running before a line's first release candidate for that
line to be a branch cut. 0.89 is too close and will be moved by hand once more,
this time across one minor. By the pattern above, 0.90 reaches its first release
candidate in early January 2027 and its stable release in mid-February 2027.

## What stays manual

- Renderer work for a new React, and build work for a new Metro. Intake finds
  the need early. It does not do the work.
- Reading upstream behavior changes that have no type change.
- Device evidence. It needs real devices and cannot be replaced by host tests.
- Tags, staging, approval and `latest`. These stay with the owner.

## Decisions for the owner

1. **Does `main` follow the nightly builds?** Recommended: yes, as the fork does,
   once renderer changes have slowed. Then lines take fixes only, and every fix
   for users is a backport. The other way is to keep `main` on the newest stable
   line and carry the nightly versions on a `next` branch. Then every change has
   to be merged forward, and conflicts land on the side nobody is using yet.
2. **How many lines get patches?** Recommended: the newest line and the one
   before it. Every extra line adds a cherry-pick, a CI run and a device run to
   each fix.
3. **Does a React Native patch need a release here?** Recommended: no. Release
   only when a check fails or a fix is ready.
4. **Do prereleases go out during the release candidate weeks?** Recommended:
   yes. Applications can try the line early, and the starter apps are tested
   against real published bytes.
5. **May intake merge its own branch when everything passes?** Recommended: yes,
   after a month of report-only runs.

## Not yet verified

- React Native keeps a single-file snapshot of its public API,
  `packages/react-native/ReactNativeApi.d.ts`, and a tool that compares two
  snapshots and says whether a change is breaking (see the
  [tool's README](https://github.com/react-native-tvos/react-native-tvos/blob/main/scripts/js-api/README.md)).
  Our extractor reads the per-file generated types from the npm package instead.
  The snapshot may remove the alias noise or serve as a second opinion. It has
  not been compared with the ledger, and it may have to be fetched from the Git
  tag if the npm package does not include it.
- Whether nightly packages always carry complete generated types.
- The effect of TV-only items being checked only at fork releases and
  prereleases, since the fork publishes no nightly.
- Dates after December 7, 2026 are projections from the release pattern.
