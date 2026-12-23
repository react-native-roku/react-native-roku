# Versioning

Versions follow the React Native minor. The first stable releases of the 0.86
and 0.88 lines are `0.86.0` and `0.88.1`. The 0.86 line had earlier
prereleases on npm. The release tools read the minor from the compatibility
registry and require device evidence before stable promotion.

## Owner decisions

1. **Scheme.** RN-matched versions, `0.<RN minor>.<patch>`, one release line per
   React Native minor.
2. **First stable versions.** `0.86.0` for `rn-0.86` and `0.88.1` for
   `rn-0.88`. The `v0.88.0` tag records the tested source.
3. **Old candidates.** The `1.0.0-rc.*` versions were deprecated after 0.86.0
   was published.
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
- `0.88.x` supports React Native 0.88 and react-native-tvos 0.88.
  A release line is one RN minor.
- The patch number is react-native-roku's own counter within the line. It is not
  React Native's patch number. Which RN patch the line was reviewed against is in
  `compatibility/registry.json` and in the line's `surface.json`.
- A prerelease keeps the existing shape: `0.86.0-rc.1`, `0.86.0-rc.2`.
- Caret ranges do what an application wants: `^0.86.0` means `>=0.86.0 <0.87.0`,
  so an application stays on its React Native minor and takes fixes.

What each part may change, replacing "semver from 1.0" in
[API stability](api-stability.md):

| Release                            | Stable exports                                                                  | Experimental exports       |
| ---------------------------------- | ------------------------------------------------------------------------------- | -------------------------- |
| Patch in a line (0.86.0 to 0.86.1) | No breaking change                                                              | Changelog lists any change |
| New line (0.86.x to 0.88.x)        | May break where React Native removed or changed the API and the diff records it | May change                 |

The deprecation steps stay (deprecate, keep for a line, then remove), counted in
lines instead of minors.

## Beta exception in 0.88.4

This patch makes one breaking change during the beta. Libraries that used
the adapters bundled in 0.88.3 now need their own Roku implementation or
a companion. Follow the [upgrade steps](upgrading.md). The patch rule above
still applies to subsequent releases.

`@react-native-roku/adapters` also follows the React Native minor. Its patch
counter is independent, starting at `0.88.0-rc.0` for the 0.88 line. Its
optional renderer peer starts at the 0.88.4 candidates and stays within
0.88. Binding compatibility is checked separately by level.

## Branches, tags and dist-tags

- A release branch names the exact package version, for example
  `release/0.86.0` or `release/0.88.1`. Development uses its own branches. A fix
  for an older line goes into its next patch release.
- Tags are `v0.86.0`, `v0.86.0-rc.1`: unchanged in form.
- npm dist-tags:
  - `latest`: the newest stable version of the line the owner designates as
    recommended (normally the newest line that has device evidence).
  - `next`: the newest prerelease of any line.
  - `rn-0.86`, `rn-0.88`: the newest stable version of each line, so an application can
    install `react-native-roku@rn-0.86` or `react-native-roku@rn-0.88`. npm
    requires a dist-tag that does not parse as a semver range.
  - Stable preparation selects the RN line tag. Pass `--latest` only when the owner designates it as recommended.

## Adopting a new React Native minor

1. When `react-native@<minor>.0` and `react-native-tvos@<minor>.x-0` are published, run
   `pnpm compat:surface`, `pnpm compat:diff <old> <new>` and
   `pnpm compat:ledger <new> --from <old>` (see [surface inventory](https://github.com/react-native-roku/react-native-roku/blob/HEAD/docs/rn-surface.md)).
2. The diff names which classified ledger entries RN removed or changed. Decide
   each: adapt, keep as `partial` with a limitation, or mark `unsupported`.
3. Prepare the new development line, then bump `compatibility/registry.json`
   (`react-native` module version and the contracts' `reactNativeReference`),
   `@react-native/normalize-colors`, and the coordinated toolchain cohort the RN
   minor needs. Run the full check and the device lanes.
4. Release `0.<new>.0-rc.1` under `next` only, collect device evidence
   with `pnpm release:device-evidence` on that archive, release `0.<new>.0` and move
   `latest` when the owner agrees.
5. The previous line keeps getting patch releases for as long as the owner
   supports it. Say so in the README.

Gate: from the first release of a line, `pnpm check:rn-surface` must pass for that
line, so no export of its React Native surface is unclassified; `--strict` adds
props and members once they are classified.

## Migration

Use the RN-matched line for new candidates. Keep the old 1.0 candidate
receipts with their original artifact hashes. The owner decides when to
publish the new package and deprecate superseded candidate versions. A local
runtime checkout or an app's integration branch can use the packed archive
before publication.
