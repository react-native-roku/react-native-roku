# Commit path and early presentation, November 27, 2026

Plan and pre-registered rules: [PLAN.md](PLAN.md). Roku Ultra 4850X, firmware
16.0.4, 1080p UI, SDK 2.19.1. Shelf A/Bs use four launches each, image
catalog four or two each, alternating. Raw data:
`.local/solid-parity-climb-20261127/` in the campaign checkout.

## Where the time went

Exact per-phase timestamps on the device (React render, Yoga and text, restyle
check, field plan, apply) replaced CPU-profile estimates. On the 24-card shelf
a focus move spent about 13 ms in React render, 6–8 ms laying out the new
title (Yoga plus per-character line breaking), and about 6 ms in the restyle
check, field plan and native apply. Waiting for the device to confirm focus took
under 1 ms. A screen written to render only what changed (`catalog-ideal`)
still took 23–28 ms.

## Decisions

| #   | Candidate                                                               | Result                                                                                                                     | Decision |
| --- | ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | -------- |
| 1   | Paint-only commits                                                      | Shelf 2.1 ms slower: two of three titles wrap, so it fell back and its checks were pure cost                               | Reject   |
| 2   | One-line text fast path                                                 | Neutral                                                                                                                    | Reject   |
| 3   | Paragraph cache, first version                                          | Shelf +2.8 ms, image catalog −1.7 ms                                                                                       | Reject   |
| 3b  | Paragraph cache, misses cost nothing                                    | Shelf +3.2 ms, image catalog +1.8 ms, `catalog-ideal` +2.9 ms, all gates                                                   | Accept   |
| 4   | Restyle check limited to changed nodes                                  | `catalog-ideal` +1.5 ms, shelf neutral, image catalog −1.4 ms on two launches                                              | Held     |
| 5   | Automatic early highlight                                               | First screen update 6.3–6.6 ms (was 33–35; Solid 5.1–5.5); full update unchanged; long route passes after a fix; all gates | Accept   |
| 6   | Early title for opt-in wrapping labels                                  | Full-state scorecard below; shelf neutral; image catalog −0.2 ms at four launches each; all gates                          | Accept   |
| 7–9 | Neighbour title prefetch, immediate scroll, render after focus handlers | Scrolling moves unchanged at about 39 ms; image catalog −1.5 ms                                                            | Reject   |

Candidate 6's pre-registered metric (first screen update) was the wrong
measure for a change that makes the first update complete: it moves the first
update from about 6.4 ms (highlight only) to about 8.4 ms (highlight and title).
The full-state scorecard is the evidence used.

## Full-state scorecard

`suite.py solid-report`: a move earns credit at the first completed swap after
both highlights, the full title (text, width, height, line count, wrapping),
focus and scroll offset are all correct. Four ABBA pairs, Solid as control. The
scorer needed two changes for builds that finish a move in one native apply;
both keep every state check.

| Screen, moves                         | React median ms | Solid median ms |
| ------------------------------------- | --------------: | --------------: |
| `catalog-presented`, one-line title   |         7.1–7.4 |         8.7–8.9 |
| `catalog-presented`, wrapping title   |             9.0 |       15.9–16.2 |
| `catalog-presented`, scrolling        |       38.9–39.3 |       14.1–15.4 |
| `catalog` (no opt-in), all moves, gap |   +19 to +21 ms |                 |

With the opt-in label, React's matched median is 1.4–3.5 ms faster than Solid
per pair. Scrolling moves remain slow: the scroll offset is written about 6 ms
after the key, but the SDK transaction that carries it commits only after
React's render, at about 38 ms.

## Final stack (candidates 3b, 5, 6 and 7–10)

Scorecard 4, `catalog-presented`, four ABBA pairs, full correct state:

| Moves     | React median ms | Solid median ms | React − Solid |
| --------- | --------------: | --------------: | ------------: |
| One-line  |            7.09 |            8.95 |         −1.86 |
| Wrapping  |            9.02 |           16.78 |         −7.76 |
| Scrolling |           13.10 |           16.06 |         −2.95 |

Matched median gap per pair −3.2 to −4.4 ms; p95 gap per pair −3.2 to +2.2 ms.
Plain `catalog`, which does not pass the opt-in title, is still about 20 ms
behind Solid: its title comes from app state through React. Candidate 10
relied on the SDK's `commitEarly`, documented for unit tests only; the release
candidate below replaces it.

## Release candidate

React's render after a focus observation is now queued as a microtask behind
the SDK's own commit microtask, which gives candidate 10's order without
`commitEarly` (`310d444`). Review then fixed two deferred-render bugs
(`6725361`, `0006dae`). Rules: PLAN.md, 18:00 addendum.

Scorecard 5 (four ABBA pairs, same scorer and Solid reference), judged after
the fact against scorecard 4:

| `catalog-presented` moves | React median ms | Solid median ms | Scorecard 4 React |
| ------------------------- | --------------: | --------------: | ----------------: |
| One-line                  |            6.76 |            8.51 |              7.09 |
| Wrapping                  |            8.87 |           15.86 |              9.02 |
| Scrolling                 |           12.56 |           13.03 |             13.10 |

Matched median gap per pair −2.5 to −4.1 ms; p95 gap per pair −3.5 to +1.3 ms.
Plain `catalog` remains 17 to 22 ms behind Solid.

Release candidate `7db8a1b` (archive `391ff3e4`) against the champion
(`82bae1e`), alternating launches:

| Workload                           | Candidate      | Champion       | Result                 |
| ---------------------------------- | -------------- | -------------- | ---------------------- |
| Holdout, median per launch (4 + 4) | 9.1–9.8 ms     | 27.4–32.5 ms   | 20.6 ms faster         |
| Holdout, p95 per launch            | 157.4–160.0 ms | 155.4–156.8 ms | 2.2 ms worse (limit 3) |
| Shelf, after last commit (4 + 4)   | 33.2–33.9 ms   | 32.7–34.3 ms   | +0.04 ms               |
| Shelf, first screen update         | 5.9–6.3 ms     | 6.2–6.4 ms     | equal                  |

The holdout endpoint is the first swap after the last SDK commit before the
next key, so the gain is the complete state: its highlight and scroll now
commit before React renders, and React's render has nothing left to write.
Its p95 is one slow move per launch in both builds. Per move, the
candidate is not faster everywhere: the first move that scrolls (Route 4)
completes at 38–41 ms in three native applies against 27–30 ms in two, and the
slow Route 6 move is 2–4 ms later; Routes 5, 7 and 8 complete 17–30 ms
sooner. Gates: smoke, images,
settings and the deep long route passed; the settings-storage gate timed out
at its final relaunch, the device failure seen before, and is repeated on the
merged release build.

## Merged release build and residency soak

The merged build (`0fe9fbd`: the release candidate plus the public type
fixes, the deferred-callback and automatic-highlight fixes and the CLI work)
passed every gate; settings storage passed on its rerun after a reboot.

A 100-round soak of the initializer catalog (2,400 inputs across grid edges,
the disabled card, row eviction, Detail and Back, and the modal) completed
every round:

| Checkpoint (rounds)            |      0 |     10 |     50 |     80 |    100 | 30 s idle |
| ------------------------------ | -----: | -----: | -----: | -----: | -----: | --------: |
| Resident memory, MiB           |  102.8 |  182.6 |  235.7 |  248.2 |  250.3 |     250.3 |
| SceneGraph nodes               |    180 |  3,284 |  4,236 |  2,065 |    390 |       390 |
| Mounted cards / observed nodes | 20/131 | 32/197 | 32/197 | 32/197 | 32/197 |    28/175 |

React's tree held the same mounted cards and nodes at every checkpoint.
SceneGraph nodes are reclaimed in waves. Resident memory levels off: the last
checkpoint is 6.2% above round 50 (rule: within 10%), and rounds 80 to 100
added 2.1 MiB.

## Final build

`94398e0` (archive `d413b7f9`): the merged build plus the scroll indicator in
the early write (`255c2ed`). Rules: PLAN.md, 18:27 addendum. All gates passed,
settings storage on its first try.

Key to the swap after the move's last native apply, median of four launches
(champion: the four launches alternated with the final build):

| Holdout move              |    Final | Release candidate | Champion |
| ------------------------- | -------: | ----------------: | -------: |
| Route 4, the first scroll |    23 ms |           40.5 ms |    29 ms |
| Route 6, mounts new rows  | 159.5 ms |            158 ms |   156 ms |
| Routes 5, 7 and 8         | 8–9.5 ms |           7–10 ms | 28–38 ms |

The Route 4 move now completes in two native applies. Every other move is
within 1.5 ms of the release candidate, and the launch median is 9.6 ms
against 9.4 ms; the shelf after the last commit is 33.2 ms against the
champion's 33.3 ms. Accept. Against the champion, the holdout p95 (the Route 6
move) is 3.2 ms later, 0.2 ms past the release candidate's 3 ms limit.

Scorecard 6 on the same archive, four ABBA pairs:

| `catalog-presented` moves | React median ms | Solid median ms | React − Solid |
| ------------------------- | --------------: | --------------: | ------------: |
| One-line                  |            7.14 |            8.69 |         −1.55 |
| Wrapping                  |            9.00 |           16.16 |         −7.16 |
| Scrolling                 |           11.60 |           13.84 |         −2.24 |

Matched median gap per pair −2.4 to −4.4 ms; p95 gap per pair −3.0 to +3.5 ms.
Plain `catalog` is 18 to 23 ms behind Solid.

## Hour-long soak of the final build

600 rounds of the same journey on the final build's catalog (archive
`d413b7f9`): 14,400 inputs in 60.5 minutes, every round completed.

| Checkpoint (rounds)  |     0 |   100 |   250 |   300 |   400 |   550 |   600 | 30 s idle |
| -------------------- | ----: | ----: | ----: | ----: | ----: | ----: | ----: | --------: |
| Resident memory, MiB | 103.1 | 249.8 | 252.1 | 252.3 | 252.1 | 252.2 | 252.2 |     252.2 |
| SceneGraph nodes     |   180 | 1,622 | 5,078 |   736 |   293 | 4,280 |   293 |       293 |

Resident memory stayed between 252.1 and 252.3 MiB from round 250 to the
end. SceneGraph nodes were reclaimed in regular waves and ended at 293, and
React's tree held 32 mounted cards and 197 observed nodes at every
checkpoint. The host-observed response to each input kept a median of 136 ms
throughout.
