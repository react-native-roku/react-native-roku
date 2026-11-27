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
relies on the SDK's `commitEarly`, documented for unit tests only. A later
change removes it: React's render after a focus observation is queued as a
microtask behind the SDK's own commit microtask, which gives the same order
without an unsupported call (host-tested; confirm on a device).
