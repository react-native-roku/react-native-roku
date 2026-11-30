# Pushing and popping screens 1,200 times, 2026-11-30

The `stack-soak` journey (`benchmarks/consumers/replay.mjs`) runs the stack
fixture ([`Stack.tsx`](../../../consumers/Stack.tsx)): each round opens two
screens of 12 cards and goes Back twice, checking focus at every step. Every 10
rounds it records the channel's memory (`query/chanperf`), the rendered tree
(`query/app-ui`) and every SceneGraph node in memory (`query/sgnodes/all`).

Device: Roku Ultra 4850X, firmware 16.0.4. Runtime: the `maturity/next`
snapshot at `d99d41d` (unreleased). `ROKU_SOAK_ROUNDS=300`: 1,200 screens
opened and closed, 1,200 Back presses.

| Round | Anonymous memory | Rendered tree | All SceneGraph nodes |
| ----: | ---------------: | ------------: | -------------------: |
|    10 |          30.0 MB |            57 |                  701 |
|    20 |          34.4 MB |            57 |                  181 |
|    50 |          36.9 MB |            57 |                  493 |
|    80 |          37.5 MB |            57 |                  597 |
|   150 |          38.0 MB |            57 |                1,065 |
|   160 |          37.8 MB |            57 |                  129 |
|   250 |          38.1 MB |            57 |                  493 |
|   300 |          38.1 MB |            57 |                  805 |

Memory grows for the first 80 rounds and then holds within 0.6 MB for the
remaining 220. The rendered tree has the same 57 nodes after every round.
`sgnodes/all` also lists screens that were removed but not yet released; they
hang off a few detached roots and are collected in batches (1,065 nodes at
round 150, 129 at round 160), so the count is a sawtooth, not a leak. The
journey fails if the rendered tree changes or memory grows more than 2 MB over
the second half of the run. A 100-round run passed the same way.
