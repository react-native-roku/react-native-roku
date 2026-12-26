# Host work-counter gate

Run `pnpm perf:counters` from a runtime checkout with its frozen dependencies.
`pnpm check:fast` also runs the gate, including on pull requests. The replay uses
a production React build, the host focus model, fixed font metrics, and a recording
SceneGraph port. It uses a virtual clock for the reference app's three data waves.
There are no device, network, browser, or firmware dependencies.

The workload opens a detail route twice and sends Back to the exact opener each
time. It measures startup and a single focus move as separate steps. TV Reference
starts on its profile picker and includes entering Home. The title
fixture keeps Home mounted under the title.

## Replay the title steps

In the [title fixture](../examples/title-counter/App.tsx), start at
`card-0-0` under On Deck. Follow the
[recording script](../scripts/perf-counters/standalone.mjs) in order.

1. Press Down to `card-1-0` under My List (`focus-move`). Its focus
   handler scrolls the page to zero and prevents the default reveal.
2. Press Select to open Night Train (`first-open`). Only this card opens
   the title. Expect `title-play` to receive focus. Play has no playback
   handler in this fixture.
3. Press Back (`back`). Home becomes visible and the app requests focus
   on `card-1-0` through the opener ref.
4. Press Select and Back again (`warm-open` and `warm-back`). Check the
   same two focus targets.

Use [the stream example](examples.md#play-a-local-clip) for playback.

## Read a counter report

| Counter                           | Work counted in each step                                                                      |
| --------------------------------- | ---------------------------------------------------------------------------------------------- |
| `commits`                         | Applied renderer commits, including native refreshes                                           |
| `layoutEntries`                   | Entries returned by every layout solve, including work in preparations later discarded         |
| `nativeFieldWrites`               | SceneGraph `set` calls, including repeated writes and focus writes in the host model           |
| `rasterRequests`                  | Cache acquisitions, including hits for pending or resident entries                             |
| `bitmapDraws`                     | Cache misses that reserve a bitmap and submit its render                                       |
| `rgbaBytes`                       | Logical RGBA bytes reserved by those misses                                                    |
| `focusTableRebuilds`              | Focus table computations, even if they send no update                                          |
| `jsFunctionCalls`                 | Function entries in the host frontend bundle, counted with V8 precise coverage                 |
| `firstJsFunctionCalls`            | Distinct function bodies entered for the first time in the app lifetime                        |
| `nativeRasterFontInterfaceChecks` | Projected BrightScript `GetInterface` calls in font family validation per newly drawn text run |
| `nativeDrawReplyCalls`            | Projected SceneGraph event and node calls in the reply handler per newly submitted text draw   |

The JavaScript counts cover the esbuild host frontend, including fixture code.
V8 reports function entries without sampling or a clock. CI uses the Node
version in `.node-version`. The raster projections read the Task and
render-thread BrightScript in the runtime under test and apply the
successful-path call counts to the actual draws issued by the replay. Cache
hits contribute no native draw work. An app's own recorder emits the original
seven counters in v1 reports. Compare reports with matching schemas.

The startup phase includes the first render and its layout, as checked by the
existing startup markers. Each phase drains queued commits and focus observations.
The gate checks acknowledged focus and cleans up the fixture after the second
return. It scores work on the simulated host path. Device startup, font and
bitmap transport, and time to visible focus require device measurements.

## Compare the commit engines

```sh
node scripts/perf-counters.mjs record --extended > planned.json
node scripts/perf-counters.mjs record --engine=direct > direct.json
pnpm perf:counters compare planned.json direct.json
```

The script writes the record directly to standard output. Use `--extended`
for the planned recording so the two reports share schema v3. A plain
planned recording uses v2 and can't be compared with the direct report.
Keep the same workloads and steps on both sides. The comparison exits
with status 1 if a checked count increases.

Both extended reports include the existing commit, field
write, JavaScript call, focus, and raster counters. They also report these
operational counts.

| Counter               | Work counted in each step                                                                         |
| --------------------- | ------------------------------------------------------------------------------------------------- |
| `nodeVisits`          | Host nodes examined by field traversal, including nodes inspected and skipped and repeated visits |
| `nodeVisitsPerCommit` | Field visits since the previous issued commit in that step, in commit order                       |
| `yogaCalculations`    | Calls to Yoga's `calculateLayout`, including repeated and scoped calculations                     |
| `textMeasures`        | Calls into the engine's Yoga text-measure callback                                                |
| `nativeNodeCreates`   | Successful SceneGraph `create` calls, including font resources                                    |

The extended planned replay counts work in preparations later discarded. Its
per-commit counts include any such visits before the next issued commit. The
legacy `layoutEntries` counter remains in v2 and describes the planned
layout's result entries. The direct build reports its own visits at the
end of each issued commit. The comparison gates aggregate step counts and
reports per-commit visits in the JSON.

Use `pnpm perf:counters update --engine=direct --reason="..."` to record the
direct baseline after the direct engine completes every replay journey. Check
it with `pnpm perf:counters --engine=direct`. The default command checks the
existing planned baseline and report schema.

## TV Reference journeys with late replies

```sh
pnpm perf:counters --journeys
pnpm perf:counters --journeys --reply-delay-ms=200
pnpm perf:counters record --journeys --engine=direct
```

The paired replay reads `open-back`, `row-move` and their profile setup from
`examples/tv-reference/journeys.json`. Both engines run the same application
with the same virtual key times. A phase ends at the next scripted key time
or the first detail data timer. Its boundary tick runs in the following phase,
which also counts work from any earlier replies that land there. Each replay
checks observed focus before sending the next key and checks outstanding
replies at the fixed journey deadline.

The default font and raster responders deliver pending replies on the timer
turn after the next commit. A 1,000 ms virtual deadline lets a stable screen
receive its final replies. `--reply-delay-ms` replaces that policy with a fixed
virtual delay between 0 and 5,000 ms. Focus milliseconds describe this virtual
schedule. Use D1 on the TVs to measure device latency.

The planned replay counts each preparation start and each outstanding
preparation superseded before publication, through load-time probes.
The fixed-clock reports include the per-phase deadlines alongside the raw
counters. The earlier planned and direct recordings remain in
`benchmarks/host-counters-reference-journeys-baseline.json`.

### Compare payload bytes

```sh
pnpm perf:counters --journeys --payload-bytes
pnpm perf:counters record --journeys --payload-bytes --resolution=720p --engine=direct
```

The paired report adds informational byte columns for both engines at 720p
and 1080p. It replays open, data waves, Back, horizontal row moves and
vertical row crossings. The logical viewport stays 1920×1080 while the host
models the UI pixel scale and texture bounds for each resolution. The payload
replay uses the packaged image loader so static artwork is measured as
`pkg:/` references. Use
`--resolution=720p` or `--resolution=1080p` for one mode. A single-engine
record includes the per-phase values in its top-level `payloadBytes` entry.

Focus-table bytes are the UTF-8 size of each complete published JSON string,
including its envelope. Native string bytes are the UTF-8 size of other
JavaScript field values sent through the SceneGraph port. Arrays and object
values are measured using compact JSON, with nested native references
represented by `null`. This counts logical payload at the host port. SDK
field coalescing, platform encoding, protocol headers and on-device memory
use are outside the measurement. The modeled router's local writes are
represented in the focus table. The informational replay uses its own
options and leaves the existing counter gates and baselines unchanged.

Run `pnpm perf:counters gate-direct` to cap JS calls, first JS function entries,
node visits, Yoga calculations, native field writes and native node creates
for both direct workload sets. `check:fast` runs this gate
alongside the planned gate. The TV Reference gate checks each phase and the sum
of all phases independently against
`benchmarks/host-counters-reference-journey-caps.json`. Use
`pnpm perf:counters update --journeys --reason="Describe the improvement"`
to tighten that file against a new direct recording on the same clock. Use
`pnpm perf:counters update --engine=direct --reason="Describe the improvement"`
to tighten the standalone direct baseline.

## Read a failure

```text
FAIL player-like-title/focus-move layoutEntries: 0 -> 357 (+357)
FAIL player-like-title/focus-move rasterRequests: 0 -> 80 (+80)
```

The fields are workload, step, counter, accepted count and current count. Here a
single Down forced a layout of the retained Home and reacquired 80 resident
rasters. Look at that move before investigating Select. A higher request count
with unchanged bitmap draws and RGBA bytes indicates added cache hits.

If `nativeRasterFontInterfaceChecks` or `nativeDrawReplyCalls` increases with
the same draw count, inspect the BrightScript worker or reply handler for extra
calls on each draw.

### Why two direct checks can disagree

`pnpm perf:counters --engine=direct` compares all standalone v3 counter
totals per step. `pnpm perf:counters gate-direct` checks the six counters
listed above for standalone steps **and** TV Reference journey phases
and totals. For example, more `rasterRequests` by itself can fail the
standalone comparison while passing the six-counter check. A regression
limited to a late-reply journey can do the reverse.

The [comparator](../scripts/perf-counters/report.mjs) reports decreases
as well as increases. The current numeric tolerances are zero.
`nodeVisitsPerCommit` is a breakdown for diagnosis. The comparison
uses the step's total `nodeVisits`. Missing focus destinations and
missing instrumentation sites can also fail a replay.

## Rebaseline intentionally

```sh
pnpm perf:counters
node scripts/perf-counters.mjs record > after.json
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

| Runtime comparison                                                      | Host title replay                                                                                                                                                                                                         | Recorded Ultra first-open delta                                                                                   |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Pre-nav `abd24189` → isolated focus-scroll `c7c3f7f8` (tree `28347640`) | Down layout entries 0 → 357, raster requests 0 → 80, commits 1 → 2, JS entries 118,884 → 332,924. Gate fails.                                                                                                             | +1.755 s on the isolated tree. The Dec 2 effective nav merge cost +1.815 s in REQ-integrate-18.                   |
| rc.3.1 `c368577e` → navperf `5ba6f87e`                                  | Down layout entries 357 → 0, raster requests 80 → 0, commits 2 → 1, JS entries 333,105 → 119,312. The exact comparator still flags focus rebuilds on Down and both Backs, and first-called bodies on first open and Back. | −1.610 s, REQ-navperf-2. The real app's single-Down replay removed 1,250 layout entries and 12 raster cache hits. |
| rc.2 `d3cf4d3` → rc.3.1 `c368577e`                                      | Same Down layout, raster and commit increases as the isolated focus-scroll tree. Both Backs also add 357 entries, 80 requests and one commit. First open adds 6,752 JS entries and nine of each native call count.        | +1.865 s paired, REQ-integrate-14. Arm medians 11.265 → 13.110 s.                                                 |
| Pre-audit `2da81ee5` → ZIP A `411467aa`                                 | First open adds 9 font-interface checks, 9 reply calls, and 18 JS entries. Startup adds 240 of each native call count, 228 JS entries, and 25 first-called bodies. Gate fails.                                            | +0.485 s paired, REQ-integrate-17. This group also brackets libs and decode changes.                              |

The synthetic shelf has more tracked labels and fewer layout entries than the
real home screen of a large app. In that app's verified production frontend, first open also
submits three single-run text draws on each arm, projecting the same nine added
font-interface checks and nine added reply calls. The archive replay also
exercises additional timer retirement and callback guards. Its full-frontend
JS entry totals vary across repeats. The historical Ultra timing covers the
whole open, so the time spent in each added operation remains unknown.
