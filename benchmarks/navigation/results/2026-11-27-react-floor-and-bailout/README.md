# React floor and Pressable bailout, November 27, 2026

Plan: [PLAN.md](PLAN.md). Roku Ultra 4850X, firmware 16.0.4, champion runtime
`b54dcd0` (the end of the [Solid parity climb](../2026-11-27-solid-parity-climb/README.md)).

## Floor

Four launches each, alternating; key-down to completed swap, later moves.

| Shelf app                             | Median ms (range) | p95 ms |
| ------------------------------------- | ----------------: | -----: |
| `catalog` (all 24 cards re-render)    |  34.1 (33.3–35.5) |   41.4 |
| `catalog-ideal` (4 components render) |  27.6 (26.8–28.7) |   37.1 |
| Solid                                 |     5.1 (5.0–5.2) |    6.3 |

Re-rendering unchanged cards costs about 6.4 ms. A React app that renders only
what changed is still 22.5 ms behind Solid, so most of the gap is in the
runtime's per-update path, not in the app's re-renders.

A CPU profile of `catalog-ideal` (1 kHz, about 30 moves) puts about 22 ms of
JavaScript in each move, starting from the native focus observation:

- Commit field preparation, about 58%: the layout pass update and its Yoga
  solve (about 7 ms per move, about half of it laying out the changed title
  text: native width calls plus per-character line breaking), the restyle
  check, and the field plan walk.
- React render, about 21%.
- Applying the native tree, about 12%.

The large asynchronous layout block in the profile is startup, not per move.

## Pressable bailout

`b0c0a70` (kept as `refs/climb/bailout-rejected`): an outer component that
publishes the latest props and an inner `memo` component. It cut card element
rebuilds from 24 to 2 per move, but the outer component and inline `ref`
callbacks still run for every card.

| Workload      | Saved median / p95 ms | Launches |
| ------------- | --------------------: | -------: |
| Shelf         |         +1.07 / −0.11 |    4 + 4 |
| Image catalog |         +0.38 / −0.58 |    2 + 2 |

**Reject**: under the 1.5 ms bar. The floor above shows that even a perfect
bailout could recover at most about 6 ms on this screen.
