# Solid parity climb, November 27, 2026

**Decision: ship** the five accepted changes below on `perf/solid-parity-climb`.
Parity with Solid was **not** reached: React is still about 29 ms behind on the
24-card shelf and 17 ms behind on the 48-row image catalog at the median. The
plan, metric and gates are in [PLAN.md](PLAN.md); every trial, including the
rejected ones, is in [LEDGER.md](LEDGER.md).

## Closing scorecard

Roku Ultra 4850X, firmware 16.0.4, 1080p UI, SDK 2.19.1. Eight shelf launches
and four image-catalog launches alternating React and Solid, both orders.
Latency is device key-down to the completed swap after the move's last native
update, first move excluded. Each launch's p95 on the image catalog is its
worst of six moves.

| Workload      | Build                      | Median ms | p95 ms |
| ------------- | -------------------------- | --------: | -----: |
| Shelf         | React at start (`c264a47`) |      42.8 |   49.8 |
| Shelf         | React at end (`9be67d0`)   |      34.0 |   40.1 |
| Shelf         | Solid                      |       5.1 |    6.1 |
| Image catalog | React at start             |     120.4 |  256.1 |
| Image catalog | React at end               |      30.3 |  156.9 |
| Image catalog | Solid                      |      13.0 |   19.8 |

React launches of the same build differed by at most 0.9 ms (shelf) and
1.0 ms (image catalog) at the median.

## Accepted changes

1. Layout from fixed-size boxes (`b129b67`, `3fe3216`): Yoga solves from the
   smallest fixed box that holds every change. Shelf 43.2 → 36.8 ms.
2. Persistent layout fixes (`f3cd3ac`, `0ca60bd`, `ef99b20`): three cases where
   the persistent Yoga tree shipped in 0.3.0-alpha.0 disagreed with a fresh
   tree (wrapped gaps with percentages, baseline alignment, text measured for
   a narrower line). Accepted with change 1; found by property tests.
3. Native tasks stop when the channel closes (`3ec72af`). Accepted on gates;
   not yet confirmed on the device (see below).
4. FlatList overscan lags during rapid scrolling and fills the full window
   after 400 ms of quiet (`9106637`, `0db4420`). Image catalog 119.3 → 30.8 ms.
5. Fewer hooks and allocations per `Pressable` render (`d38b056`, `b54dcd0`).
   Shelf 36.8 → 33.7 ms.

## Deviations from the plan

- Change 4 was judged with the image catalog as its primary workload (median
  saved ≥ 1.5 ms there, shelf not worse than 1 ms). That rule was written after
  the change's first quick read, so by the campaign rules its acceptance is
  exploratory. Its first version failed the catalog route gate because the
  window stayed short at rest; the accepted version restores the settled
  window.
- The Ultra wedged 17 times: channel exit timed out and the next channel
  compiled but never ran `main`. Launches that failed this way were kept and
  retried once after a reboot. Four settings-storage gates timed out on their
  final relaunch after all their checks had passed, and two smoke gates timed
  out waiting for the first scene on a wedged device. The ones belonging to
  builds that were later accepted (scroll, Pressable, final combination) were
  rerun alone after a reboot and passed; the others belonged to builds that were
  superseded or rejected for other reasons. Every accepted build passed every
  gate.
- A first round had a harness bug that reused launch directories. Its numbers
  are kept in the ledger but were not used for a decision.

## Rejected or closed

- Commit-pipeline field planning: no device gain (+0.2 ms).
- Fewer Pressable hooks alone: +1.2 ms, under the 1.5 ms bar; it shipped later
  combined with further trimming.
- Precompiled Hermes bytecode: the Ultra refuses sideloaded bytecode without
  Roku's `rsg_typescript` developer token.

## Where the remaining time goes

A CPU profile of the shelf after changes 1–3 shows the work per move still
starts from the native focus observation. React render is now the largest part
(about 12 ms on the device); the layout pass fell by about 40%. The next
candidates are render cost per card, measuring the changed title once, and the
device's slow channel exit. Generated channels set `sdk_instant_resume=1`, so
Home suspends a channel instead of closing it; checking change 3 needs a test
of the close path.

## Raw data

Per-launch traces, scorecards, profiles, fixtures and tools are outside the
repository in `.local/solid-parity-climb-20261127/` of the campaign checkout.
[SHA256SUMS](SHA256SUMS) lists the key files by path relative to that folder.
