# React Native surface inventory

`compatibility/registry.json` reviews what react-native-roku exports. It says
nothing about what React Native exports that react-native-roku does not. The
inventory closes that gap: for each React Native minor it lists every public
item of `react-native`, a ledger says how react-native-roku handles each one,
and a diff command shows what changed between two minors.

| File                                              | Written by                   | What it is                                                               |
| ------------------------------------------------- | ---------------------------- | ------------------------------------------------------------------------ |
| `compatibility/react-native/<minor>/surface.json` | `pnpm compat:surface`        | Generated: every export, prop and member                                 |
| `compatibility/react-native/<minor>/status.json`  | people, `pnpm compat:ledger` | The ledger: a status for every item                                      |
| `compatibility/react-native/<minor>/REPORT.md`    | `pnpm compat:report`         | Generated gap report                                                     |
| `compatibility/react-native/diffs/<a>-to-<b>.*`   | `pnpm compat:diff`           | Generated: what changed, and which ledger entries it touches             |
| `compatibility/react-native/priorities.json`      | people                       | Which gaps matter for TV apps; proposed statuses for what does not apply |

Only the minor that `compatibility/registry.json` pins for `react-native` needs
a ledger. The other surfaces exist so that `compat:diff` can run offline.

## What counts as the surface

The runtime value exports of the `react-native` entry: components with every
prop (inherited ones included, each tagged with the interface that declares it,
and with its `@platform` when the declaration has one), API objects and classes
with their static and instance members, hooks, functions and constants. Type-only
exports are listed by name (`typeOnlyExports`); they need no runtime adapter.
Items that `react-native-tvos` adds are marked `tvos: true`.

React Native's `index.js` is also parsed (never run): `runtime.removedStubs`
names APIs whose export now throws an explanatory error, and `runtime.runtimeOnly`
and `runtime.declaredOnly` must stay empty, which shows the declarations and the
runtime agree.

## Where the declarations come from

react-native 0.80 and later ship `types_generated/`: a snapshot of the public API
translated from the Flow sources and selected by the `react-native-strict-api`
export condition (from 0.88 it is the default `types` condition and the old
declarations moved to `types_DEPRECATED/`). It is the closest thing to an
official list of the public API, so it is the base of the surface. A release
without it falls back to the legacy `types/` entry. The choice is recorded in
`surface.json` under `header.reactNative.typesSource`.

react-native-tvos 0.86 lists the strict entry in its `package.json` but does not
ship the directory; it has only the legacy `types/`, and its TV additions are
`declare module 'react-native'` augmentations of those. A TV addition is
therefore found by reading react-native's declarations and react-native-tvos's
declarations of the same kind with the same reader and keeping the difference.
From 0.88 the fork ships `types_generated/` too and the two strict snapshots are
compared. `compat:diff` warns when two surfaces were read from different kinds,
because type texts and tvOS markings then change for reasons unrelated to the
API.

A type text in the surface is the compiler's rendering. It names aliases such as
`ColorValue` without expanding them, so a change inside an alias does not show;
a text longer than 240 characters is cut and carries a hash of the whole text,
so a change past the cut still shows as a change.

## Packages are untrusted data

`compat:surface` downloads the tarballs of `react-native`, `react-native-tvos`
and their `virtualized-lists` packages from the public registry into
`.local/rn-surface-cache/<package>@<version>/` (ignored by git). Each tarball's
SHA-512 must equal the registry's `dist.integrity` before it is extracted, and an
archive that contains a symbolic link is refused. The files are only read as text
by the TypeScript compiler API: nothing is installed, imported or run. The
integrity values are recorded in `surface.json`.

## Commands

```sh
pnpm compat:surface 0.86.2 --tvos 0.86.2-0   # writes compatibility/react-native/0.86/surface.json
pnpm compat:surface 0.89.0-rc.3 --no-tvos    # when the fork has no matching release yet
pnpm compat:ledger 0.86                      # add new items as unclassified, drop removed ones
pnpm compat:diff 0.85 0.86                   # markdown and JSON in compatibility/react-native/diffs/
pnpm compat:report 0.86                      # the gap report
pnpm check:rn-surface [--strict]             # part of check:fast
```

Without `--tvos` the newest `react-native-tvos` release for the same
`MAJOR.MINOR.PATCH` is used. The output is deterministic: running a command twice
writes the same bytes.

## The ledger

Every export, and every prop and member of every export, has an entry:

| Status         | Meaning                          | Needs                                                                 |
| -------------- | -------------------------------- | --------------------------------------------------------------------- |
| `supported`    | Implemented and covered by tests | at least one test                                                     |
| `partial`      | Implemented with limits          | `limitations`                                                         |
| `no-op`        | Accepted and ignored on purpose  | `limitations` saying why                                              |
| `unsupported`  | Fails with a named error         | `error`, an `rnr` code such as `C05_PLATFORM_COLOR` that `src` raises |
| `unclassified` | Not reviewed yet                 |                                                                       |

Every path in `tests` must exist. `pnpm check:rn-surface` fails when the ledger and
the surface differ (a missing or an unknown item), when a test path is missing,
when an unsupported item has no error code that `src` raises, and when the ledger
contradicts the reviewed registry. It prints counts by status.

The first ledger was seeded from `compatibility/registry.json` (module
`react-native`): its export statuses, and `partial` for the props and members the
registry lists. The 48 exports it did not cover were then classified one by one,
each with the test that shows it (see "The rest of React Native's exports" in
[compatibility](compatibility.md)). A no-op is a `partial` export in the
registry, whose limitation says so.

Android, iOS and internal APIs that have no Roku meaning are exported so the
import resolves, and fail when used with `C32_PLATFORM_API` (the one code of the
platform-only family; its message names the API and says what to use on Roku).
Use that code, not `C03_*` (graphics and layout), for another platform's API.
Native view and module registration fails with the existing
`C03_NATIVE_COMPONENT` and `C03_NATIVE_MODULE`, and platform colors with
`C05_PLATFORM_COLOR`.

## What the diff lists

`changes` holds API differences. Each has one class: `new`, `removed`,
`types only` (only deprecation, stability or optionality moved) or `runtime`.
Declarations cannot show that a new type needs no new behavior, so every other
change is `runtime` until someone reads it.

Differences of spelling or tags are under `quiet` with their reason, and the
summary counts them:

- `moved`: another interface declares the prop;
- `reordered`: a union lists the same members in another order. A type text cut
  for length cannot be compared this way and stays a change;
- `alias`: the types are written differently and expand to the same text;
- `platform`: only the platform tag differs, possibly with a move.

Props and members record `expandedHash`, a hash of the type with its aliases
followed four levels deep, and `expanded` where that text differs from the
written one. The diff compares them only when both surfaces have schema
`react-native-roku-rn-surface/v2`, so an alias that changed behind the same name
shows up too. Older surfaces are still read. The committed 0.86 and 0.88
surfaces are older: regenerate both to get this comparison.

A removed item with `check: "tv-declarations"` belongs to react-native-tvos, and
the two sides read its declarations from different sources. Look in the fork's
source before dropping support.

## Adopting a new React Native minor

1. `pnpm compat:surface <new version>`.
2. `pnpm compat:diff <current minor> <new minor>`. Removed and changed items name
   the status the current ledger gave them: those need a decision first.
3. `pnpm compat:ledger <new minor> --from <current minor>`. Entries carry over for
   items that still exist; new items arrive as `unclassified`.
4. `pnpm line:report <current minor> <new minor>` prints the work list: each
   change with its class, what Roku does with it today, what to do and the tests
   that cover it. Items several components share are listed once.
5. Classify what the diff touched, then `pnpm compat:report <new minor>`.
6. Follow [versioning](versioning.md) for the release line.

`line:report` reads the two surfaces and their ledgers and needs no install and
no network, so it can be run again after each step to see what is left. To
compare two patches of one line, keep the old `surface.json` and `status.json`
in another folder before regenerating and pass the two `surface.json` paths.
`--json` prints every item with all its ids, and `--out <file>` writes to a file.

The classes follow the declarations, not the behavior. `New upstream` lists only
items the new ledger has not classified. `Removed upstream` marks the items the
owner decides about: ones applications may use today. `Behavior` lists names that
now throw or are no longer public, and the React Native feature flags whose
default changed, appeared switched on or disappeared. Flags are compared when
`compat:surface` has downloaded both packages; the report says when it could not.
A behavior change that no flag or type shows is in none of these: read the React
Native release notes for it.
