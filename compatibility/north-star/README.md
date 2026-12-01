# North-star measurements

- `apps.json`: the open-source TV apps (URL, pinned commit, SPDX license, why).
- `<id>/roku.config.json`: the only file added to an app. `<id>/journeys.json`: its lab journeys.
- `REPORT.md`: the latest build and device results and the gaps they show.
- `player-roku-history.json`: dated counts of Roku-only code in Player.

Counting Player's Roku-only code (`node scripts/player-roku-metric.mjs --player=DIR`,
or `pnpm north-star:player -- --player=DIR`). Only files git tracks count, and nothing
under `vendor/`. A file counts once:

1. roku-suffixed: a basename with a `.roku.` part (`foo.roku.ts`, `foo.roku.test.ts`,
   `dev.roku.json`), each a place where Player forks for Roku;
2. tooling: a file under `apps/roku-react/`, or a file in any `scripts` or `tools`
   directory whose basename mentions "roku".

Gaps are the entries (and summed `allowedOccurrences`) of
`apps/roku-react/compatibility-gaps.json`. Lines are newline counts; binary files count
as files without lines. The script only reads the checkout and does not add a record
when the commit and counts equal the last one.

The `render` step mounts the built production application on RecordingSceneGraph
and reports its first commit, node count, elapsed host time, and errors. Set up
an OS profile that denies external network for builds and renders. Keep
dependency downloads separate from execution and disable lifecycle scripts.

A source-defined journey can use semantic test IDs, accessible labels, or text
with `labFocus` enabled in its Roku config. When the card data is dynamic,
`{"relative":"changed"}` after a direction requires a different focused control.
`{"relative":"start"}` requires returning to the control observed at the start
of this iteration. A Select precondition always requires an explicit name.
