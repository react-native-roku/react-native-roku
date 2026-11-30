# Focus after Back through a stack of browsed screens, 2026-11-29

The `stack` journey ([`Stack.tsx`](../../../consumers/Stack.tsx),
`benchmarks/consumers/replay.mjs`) runs three screens of 4 × 3 cards. The
screens below the top one stay mounted but hidden, as a native stack keeps
them, and Back pops through `BackHandler`; the app never asks for focus.

1. On level 1, Right, Right, Down, Right focuses card 7; Select opens level 2.
2. On level 2, the remote visits all 12 cards, ending on card 11; Select opens
   level 3, where it visits all 12 cards again.
3. Back must focus level 2's card 11, and Back again level 1's card 7.

The viewer focused 29 cards in all. Focus recovery used to remember the last
16 controls, so level 1's opener was forgotten.

Device: Roku Ultra 4850X, firmware 16.0.4.

| Build                                                              | Result                                                                 |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------- |
| Released 1.0.0-rc.4 archive `95ec6337…0a16`                        | Fails at the second Back: focus goes to level 1's first card (`s1-c0`) |
| `maturity/next` snapshot at `03c33c8` (unreleased, with `73f60dd`) | Passes: focus returns to card 11, then to card 7                       |

All 31 steps of the branch run, including 29 remote moves, passed in 3.1 s
from the first screen.
