# Versioning (draft)

Status: decided by the owner on November 30, 2026, and implemented for the
first version, `0.86.0-rc.1`. The release tooling accepts `0.<minor>.<patch>`
versions of the React Native line `compatibility/registry.json` reviews, derives
each version's `rn-0.<minor>` dist-tag (`pnpm release:check` lists it), and
requires device evidence for stable versions. The table under "What must change
in the release tooling" says what each item was; items marked done below are in
the tree, the rest are still to do.

## Owner decisions

1. **Scheme.** RN-matched versions, `0.<RN minor>.<patch>`, one release line per
   React Native minor.
2. **First version.** `0.86.0-rc.1`, published under the npm dist-tag `next` and
   the dist-tag `rn-0.86`; then `0.86.0`.
3. **Old candidates.** Once a new-scheme version is published, run
   `npm deprecate` on the `1.0.0-rc.*` versions, pointing at it.
4. **Order of lines.** Ship the 0.86.x line first, then go straight to 0.88.x.
   There is no 0.87 line.
5. **What the package ships.** Only the status ledger of its own line,
   `compatibility/react-native/<minor>/status.json`. The generated surfaces,
   the diffs and the priorities stay in the repository and out of `files`
   (done: `package.json` `files` lists the ledger of the registry's minor, and
   `pnpm check:package` fails if it lists anything else of
   `compatibility/react-native/`).
6. **Gate.** Every export of the line's React Native surface must be classified
   (`pnpm check:rn-surface` fails otherwise; done for 0.86). Props and members are
   classified later, component by component, and `--strict` (all levels) becomes
   the gate then.

## The scheme

react-native-roku moves to React Native-matched versions, as react-native-windows,
react-native-macos and react-native-tvos do. A version is `0.<RN minor>.<patch>`:

- `0.86.x` supports React Native 0.86 (and, for TV items, react-native-tvos 0.86).
  A release line is one RN minor.
- The patch number is react-native-roku's own counter within the line. It is not
  React Native's patch number. Which RN patch the line was reviewed against is in
  `compatibility/registry.json` and in the line's `surface.json`.
- A prerelease keeps the existing shape: `0.86.0-rc.1`, `0.86.0-rc.2`.
- Caret ranges do what an application wants: `^0.86.0` means `>=0.86.0 <0.87.0`,
  so an application stays on its React Native minor and takes fixes.

What each part may change, replacing "semver from 1.0" in
[API stability](api-stability.md):

| Release                            | Stable exports                                                                           | Experimental exports       |
| ---------------------------------- | ---------------------------------------------------------------------------------------- | -------------------------- |
| Patch in a line (0.86.0 to 0.86.1) | No breaking change                                                                       | Changelog lists any change |
| New line (0.86.x to 0.87.0)        | May break, only where React Native 0.87 removed or changed the API, and the diff says so | May change                 |

The deprecation steps stay (deprecate, keep for a line, then remove), counted in
lines instead of minors.

## Branches, tags and dist-tags

- One stable branch per line: `release/0.86`, `release/0.88`. `main` carries the
  newest line under development. A fix for an older line is cherry-picked to its
  branch and released as the next patch there.
- Tags are `v0.86.0`, `v0.86.0-rc.1`: unchanged in form.
- npm dist-tags:
  - `latest`: the newest stable version of the line the owner designates as
    recommended (normally the newest line that has device evidence).
  - `next`: the newest prerelease of any line.
  - `rn-0.86`, `rn-0.88`: the newest version of each line, so an application can
    install `react-native-roku@rn-0.86`. A tag named `0.86` is not allowed, because
    npm rejects dist-tags that parse as a semver range.
  - `preview` (named in `config/release.json` today) is retired or kept for the
    pre-1.0 line; decide when the scheme is adopted.

## Adopting a new React Native minor

1. When `react-native@<minor>.0` and `react-native-tvos@<minor>.x-0` are published, run
   `pnpm compat:surface`, `pnpm compat:diff <old> <new>` and
   `pnpm compat:ledger <new> --from <old>` (see [surface inventory](https://github.com/react-native-roku/react-native-roku/blob/HEAD/docs/rn-surface.md)).
2. The diff names which classified ledger entries RN removed or changed. Decide
   each: adapt, keep as `partial` with a limitation, or mark `unsupported`.
3. Branch `release/<new>` from `main`, bump `compatibility/registry.json`
   (`react-native` module version and the contracts' `reactNativeReference`),
   `@react-native/normalize-colors`, and the coordinated toolchain cohort the RN
   minor needs. Run the full check and the device lanes.
4. Release `0.<new>.0-rc.1` under `next` and `rn-<new>`, collect device evidence
   with `pnpm release:device-evidence` on that archive, release `0.<new>.0` and move
   `latest` when the owner agrees.
5. The previous line keeps getting patch releases for as long as the owner
   supports it. Say so in the README.

Gate: from the first release of a line, `pnpm check:rn-surface` must pass for that
line, so no export of its React Native surface is unclassified; `--strict` adds
props and members once they are classified.

## What must change in the release tooling

Done for `0.86.0-rc.1`: `package.json` and the starter templates, `build/release.mjs`
(line check, `rn-<line>` dist-tag, device evidence for stable versions),
`scripts/prepare-stable-release.mjs`, `config/release.json` policy text, their
tests, this document, `docs/maintenance.md`, `docs/api-stability.md` and the
README. Still to do: `docs/stable-release.md` (written for the 1.0 candidates),
`docs/upgrading.md` and the `@rn-0.86` install commands once a stable version
exists, and the separate `react-native` and tvOS fork versions in
`compatibility/registry.json`. The table below was written before the change.

| Where                                                                                                    | Assumption today                                                                                                                                                    | Change                                                                                                                                                                                                    |
| -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `package.json` `version`                                                                                 | `1.0.0-rc.N`                                                                                                                                                        | `0.86.0-rc.1` (left alone now: another agent is building rc.9)                                                                                                                                            |
| `scripts/prepare-stable-release.mjs`                                                                     | Accepts `1.0.0` or later; compares versions with `[major, minor, patch]` and prerelease order                                                                       | Accept `0.<minor>.<patch>[-pre]`; require the minor to equal the minor of the registry's `react-native` version; keep prerelease ordering                                                                 |
| `build/release.mjs` (`pnpm release:check`)                                                               | `Number.parseInt(version) >= 1` decides when device evidence is required; `releaseDistTag` is `next` for any prerelease and `config/release.json distTag` otherwise | Require device evidence for every non-prerelease; choose `latest` or `rn-<minor>` from the line; add a check that the version's minor, the registry's `react-native` minor and the ledger directory agree |
| `config/release.json`                                                                                    | `distTag: "preview"`, `versionPolicy` text about 1.0                                                                                                                | Per-line dist-tags and the new policy text                                                                                                                                                                |
| `docs/stable-release.md`                                                                                 | Written for `1.0.0-rc.N`, `release/1.0`, `v1.0.0-rc.N`, `next: 1.0.0-rc.1`                                                                                          | Rewrite the checklist for the first `0.86` release; keep the evidence rules                                                                                                                               |
| `docs/api-stability.md`, `docs/maintenance.md`                                                           | "semantic versioning from 1.0", patch/minor/major table, `1.1.0-next.0` example                                                                                     | The table above; examples in the new scheme                                                                                                                                                               |
| `README.md`, `docs/getting-started.md`, `docs/upgrading.md`, `examples/hello-roku/package.template.json` | `react-native-roku@next` commands and `"react-native-roku": "1.0.0-rc.5"`                                                                                           | Name the line (`@rn-0.86`) once stable; the template pins the current version                                                                                                                             |
| `CHANGELOG.md`                                                                                           | `## [1.0.0-rc.N]` headings, which `release:check` looks for                                                                                                         | `## [0.86.0-rc.1]`; add a short "versions before 0.86" note                                                                                                                                               |
| `compatibility/registry.json`                                                                            | `react-native` module `version` is the tvOS fork's `0.86.2-0`                                                                                                       | Record the RN version and the fork version as separate fields; the `version` of each module stays the library's own                                                                                       |
| `compatibility/device-records/<version>.json`, `build/deviceRecords.mjs`                                 | Record file named for the package version, `device.release` must equal it                                                                                           | No change in form; the first record is `0.86.0-rc.1.json`                                                                                                                                                 |
| `build/prepare-stable-release.test.mjs`, `build/device-records.test.mjs`, `build/release.test.mjs`       | Fixtures use `1.0.0-rc.N`                                                                                                                                           | Update with the code                                                                                                                                                                                      |
| `.github/workflows/release.yml`                                                                          | Triggers on tags `v*`; stages from the public repository                                                                                                            | Likely none; confirm the dist-tag input for `rn-<minor>`                                                                                                                                                  |

## Proposed first version and migration

Proposal: the next candidate is `0.86.0-rc.1`, published under `next` and
`rn-0.86`, built from the same tree as the last `1.0.0-rc.N`. `0.86.0` follows
with the device evidence the checklist already requires.

Why not keep `1.0.0`: a `1.0` promises semver for every stable export across all
of React Native's minors, which cannot hold when each RN minor removes and changes
API (the 0.86 to 0.88 diff removes `InteractionManager` and `Touchable` and changes
dozens of signatures). `0.86.x` says what is true.

Semver caveat: `0.86.0-rc.1` sorts below `1.0.0-rc.5`. Nothing stable was ever
published as 1.x and the `1.0.0-rc.N` versions sit only under `next`, so no
range with `^1` or `latest` is affected, but `npm outdated` and tools that sort
by semver would offer the old versions as newer. Migration:

1. Owner decides the scheme and the first version.
2. After the rc.9 work lands, update the tooling table above in one change with
   its tests; run `pnpm release:stable 0.86.0-rc.1`.
3. Publish `0.86.0-rc.1` under `next` and `rn-0.86` (owner's steps as in
   `docs/stable-release.md`).
4. `npm deprecate "react-native-roku@1.0.0-rc.*" "Renamed scheme: use react-native-roku@0.86 (RN-matched versions)"` so the old candidates stop being offered.
5. Consumers (Player's `roku/react-native-roku-1.0.0-rc.N` branch) change
   `react-native-roku` from `1.0.0-rc.N` to `0.86.0-rc.1`, or `~0.86.0` once stable.
6. Before the first stable version: classify props and members of the components
   apps use most, then turn `--strict` on.
