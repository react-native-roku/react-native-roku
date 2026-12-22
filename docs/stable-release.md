# Stable release checklist

Use one reviewed commit and one archive for the entire release. The 0.88 line
targets React Native 0.88.1 and react-native-tvos 0.88.1-0. A stable npm patch
can still have experimental APIs. Check [API stability](api-stability.md)
and [Roku certification](roku-certification.md) separately.

## Prepare the source

- [ ] Start from clean, up-to-date main. Check the supported line, API changes,
      SDK pins, changelog, starter dependency and [compatibility](compatibility.md).
- [ ] Run `pnpm release:stable <version>` on a clean branch and review every edit.
      For a stable 0.88 patch the default channel is `rn-0.88`. Use `--latest`
      only when the owner chooses this line for the default npm install.
- [ ] Run `pnpm check:fast` and review CI and the Linux and macOS consumer
      results. Exercise a new app from an empty directory through install,
      doctor, typecheck, audit, a preview edit and ZIP creation.
- [ ] Review the source and sign the release commit and version tag.
      Keep existing tags immutable.

## Qualify one archive

- [ ] Run `release.yml` on the version tag with blank inputs. It runs
      `pnpm check` on the packed bytes. A branch run produces a snapshot.
- [ ] Record the commit, workflow run, artifact ID and digests of the archive
      and evidence manifest. Download and verify the artifact and inspect
      [all consumer lanes](qualification.md) before building device ZIPs.
- [ ] Build the fixtures from that archive with `benchmarks/consumers/prepare.mjs`.
      Check the installed channel and idle state before sideloading. Verify
      restoration after every session.
- [ ] On the same device and firmware, pass device smoke, at least one scored
      navigation journey and [physical clipping](qualification.md#physical-roku-clipping).
      Capture the model, firmware, ZIP hashes and original results.
- [ ] Run `pnpm release:device-evidence` with the original receipts, then
      `pnpm release:check` from the clean tagged checkout. Follow the
      [release procedure](maintenance.md#versions-and-releases) for arguments.
      Repeat qualification if the source or archive changes.

## Stage and verify

- [ ] Supply the preparation run ID, both digests, clipping receipt and device
      evidence with its detached signature to the staging workflow on the same tag. Keep device evidence
      private. Stop on any missing or failed requirement.
- [ ] Compare the staged download with the reviewed archive before owner
      approval. Verify registry bytes, install a clean consumer and check
      the final distribution tags after approval.
- [ ] Publish version-specific results and limitations. Preserve a tested
      rollback version for existing users.

## Wider production use

Track cold starts, focus restoration, input, recovery, two-hour playback,
100 playback cycles per model, audio and captions on both device classes.
Record untested conditions explicitly. The [RC2 hardware report](releases/0.88.2-rc.2.md)
shows the scope of that release. Its results cannot qualify a different build.

[Historical 1.0 candidate measurements](https://github.com/react-native-roku/react-native-roku/blob/c021cd45af48723591dc70a4c5bc6afce54612b6/docs/stable-release.md#historical-10-candidate-evidence)
remain available for comparisons.

## Repository controls

Before staging, protect release tags, the workflow and the npm-release
environment. Set RELEASE_SIGNING_PUBLIC_KEY in that environment to the reviewed
ASCII-armored OpenPGP public key. Staging verifies both signatures in an empty
keyring. Never put private signing material in CI. Restrict approval to release
maintainers. Confirm private vulnerability reporting is enabled. Remove the
bootstrap token when trusted publishing supports the staging operation.
Keep prereleases on next only. Never move a stable line tag to a candidate.
