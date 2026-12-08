# Solid parity climb plan

Written 2026-11-27 00:20 EST, before the first measured launch.

- Question: which single renderer changes, stacked one at a time on the
  champion, move React's later-Down latency toward full-title Solid on the
  Roku Ultra while every accuracy gate keeps passing?
- Champion at start: `78b542b` (v0.3.0-alpha.0 plus the focus-observation fix,
  the device smoke fix and benchmark lock refresh). Each accepted candidate
  becomes the next champion. Packed archive SHA-256 values go in `LEDGER.md`.
- Solid references (unchanged since November 25): shelf `solid-full.zip`
  `40850570…`, image catalog `solid-holdout.zip` `fa337bb1…`.
- Primary metric: device key-down to the first completed SDK swap after the
  required native applies, later Downs, matched median per launch, on the
  24-card shelf (`warm`). Reported as React minus Solid.
- Transfer workload: 48-row image catalog (`holdout-timing`), same endpoint.
- Regression guard: the 72-card catalog long route (`deep-long`).
- Parity target: gap at most 2 ms at the median and 3 ms at p95 on both
  workloads. With seven to nine moves per launch, p95 is the worst move.
- Device: Roku Ultra 4850X, firmware 16.0.4, 1080p UI, SDK 2.19.1, Inter
  fonts from the fixtures. Reboot at the start and every three hours or after a
  launch that does not start; wait for Home and idle media between launches.

## Accuracy gates (pass/fail, every candidate)

1. `pnpm check:fast` on the candidate commit.
2. Device: smoke (`Pressed 2 times`), `images`, `settings`,
   `settings-storage`, and `deep-long` correctness: Card 64 opened, focus and
   offset restored after Back, no lost input.
3. The correctness replay built into `warm` and `holdout-timing`.
4. At milestones: `pnpm test:parity` and the packed lanes (`pnpm check`).

Whether every rapid move gets its own linked swap is reported, not gated:
skipping intermediate highlights while input outruns rendering is acceptable
if the destination and final state are correct.

## Design

1. A/A: two champion launches per workload for same-build noise.
2. Champion against Solid on both workloads, both orders.
3. One marked attribution run per workload to split each move into render,
   commit, native apply and swap. Target the largest part first.
4. Host loop before device time: deterministic work counters per focus move
   (React renders, SceneGraph field writes, Yoga layout passes) and the host
   timing benchmark. Only candidates that cut work reach the device.
5. Device A/B: candidate and champion alternate, two pairs in each order on the
   shelf, one pair in each order on the image catalog.

## Decision rule per candidate

Accept when all gates pass, the shelf matched median improves by at least
1.5 ms in both orders, the image catalog median does not worsen by more than
1 ms and no workload's p95 worsens by more than 3 ms. Otherwise reject and
record it. Correctness fixes found on the way are accepted on gates alone.

## Stopping rule and time box

Device time from 2026-11-27 01:05 to 08:45 EST, then a final champion against
Solid comparison and report. Rejected and failed launches stay in the ledger.
No pushes, tags or publication: everything stays on the local branch
`perf/solid-parity-climb` for the owner to review.
