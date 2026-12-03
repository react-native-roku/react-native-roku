# Host work-counter gate

Run `pnpm perf:counters` from a runtime checkout with its frozen dependencies.
`pnpm check:fast` also runs the gate, including on pull requests. The replay uses
a production React build, the host focus model, fixed font metrics, and a recording
SceneGraph port. It uses a virtual clock for the reference app's three data waves.
There are no device, network, browser, or firmware dependencies.

The workload opens a detail route twice and sends Back to the exact opener each
time. It measures startup and a single focus move as separate steps. TV Reference
starts on its profile picker and includes entering Home. The file-based router
and React Navigation native-stack use their own checked-in journeys. The title
fixture reproduces the one Down from On Deck to My List before a first title open
and keeps Home mounted under the title.

| Counter              | Work counted in each step                                                              |
| -------------------- | -------------------------------------------------------------------------------------- |
| `commits`            | Applied renderer commits, including native refreshes                                   |
| `layoutEntries`      | Entries returned by every layout solve, including work in preparations later discarded |
| `nativeFieldWrites`  | SceneGraph `set` calls, including repeated writes and focus writes in the host model   |
| `rasterRequests`     | Cache acquisitions, including hits for pending or resident entries                     |
| `bitmapDraws`        | Cache misses that reserve a bitmap and submit its render                               |
| `rgbaBytes`          | Logical RGBA bytes reserved by those misses                                            |
| `focusTableRebuilds` | Focus table computations, even if they send no update                                  |

The startup phase includes the first render and its layout, as checked by the
existing startup markers. Each phase drains queued commits and focus observations.
The gate checks acknowledged focus and cleans up the fixture after the second
return. It scores work on the simulated host path. Device startup, font and
bitmap transport, and time to visible focus require device measurements.

## Read a failure

```text
FAIL player-like-title/focus-move layoutEntries: 0 -> 357 (+357)
FAIL player-like-title/focus-move rasterRequests: 0 -> 80 (+80)
```

The fields are workload, step, counter, accepted count and current count. Here a
single Down forced a layout of the retained Home and reacquired 80 resident
rasters. Look at that move before investigating Select. A higher request count
with unchanged bitmap draws and RGBA bytes indicates added cache hits.

All seven counters currently have an exact upper bound. The report prints
decreases as well. A change that saves layout and adds focus rebuilds exposes
both results. A moved or missing instrumentation site and missing focus
destinations also fail the check.

## Rebaseline intentionally

```sh
pnpm perf:counters
pnpm perf:counters record > after.json
pnpm perf:counters compare benchmarks/host-counters-baseline.json after.json
pnpm perf:counters update --reason "Restore the opener without a full-scene Back refresh."
git diff -- benchmarks/host-counters-baseline.json
```

Use the update command when the work changed as intended. Give one line naming
the change, review all counter deltas, and commit the baseline with the change
that explains it. Rebaseline landed improvements so later changes cannot spend
the recovered work up to the previous ceiling. The check and comparison commands
never write the baseline.

## Historical validation

The same title replay and comparator ran against clean historical runtime
worktrees with identical fixture code and dependencies. For example, record each
arm with `pnpm perf:counters record --runtime /path/to/runtime-worktree --workload player-like-title`,
then run `pnpm perf:counters compare before.json after.json`.

| Runtime comparison                                                      | Host title replay                                                                                                                                                  | Recorded Ultra first-open delta                                                                                      |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| Pre-nav `abd24189` → isolated focus-scroll `c7c3f7f8` (tree `28347640`) | Down layout entries 0 → 357, raster requests 0 → 80, commits 1 → 2. Gate fails.                                                                                    | +1.755 s on the isolated tree. The Dec 2 effective nav merge cost +1.815 s in REQ-integrate-18.                      |
| rc.3.1 `c368577e` → navperf `5ba6f87e`                                  | Down layout entries 357 → 0, raster requests 80 → 0, commits 2 → 1. Focus rebuilds 1 → 2 on Down and both Backs. The exact comparator flags those three increases. | −1.610 s, REQ-navperf-2. The actual Player single-Down replay removed 1,250 layout entries and 12 raster cache hits. |
| rc.2 `d3cf4d3` → rc.3.1 `c368577e`                                      | Same Down increases as the isolated focus-scroll tree. Both Backs also add 357 entries, 80 requests and one commit. Title opens have identical counters.           | +1.865 s paired, REQ-integrate-14. Arm medians 11.265 → 13.110 s.                                                    |
| Pre-audit `2da81ee5` → late integration group `411467aa`                | All seven counters match on all title steps.                                                                                                                       | +0.485 s paired, REQ-integrate-17. This group also brackets libs and decode changes.                                 |

The last row is a coverage gap. This fixture catches the focus-scroll work and
does not reproduce the late integration group's roughly half-second cost. The
synthetic shelf has more tracked labels and fewer layout entries than the real
Player Home. Its counter deltas have no conversion to seconds.
