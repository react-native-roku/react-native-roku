# Commit path plan

Written 2026-11-27 09:45 EST, before the first measured launch. Champion:
runtime `b54dcd0` (fixtures from the Solid parity climb's final trial).

- Question: can the commit that follows a focus move do work proportional to
  what changed (paint and same-size text), instead of a layout pass, Yoga solve,
  restyle check and field-plan walk over the tree?
- Candidates, each one change on the champion:
  1. Paint-only commits: when every change in a commit is a paint style or a
     text whose measured size is unchanged, write those fields directly and
     skip layout and planning. A differential test must show identical native
     writes to the full path over random edit sequences.
  2. One-line text fast path: a text that has no line break and fits its width
     is measured with one width call instead of per-character line breaking.
     A property test must show identical results to the full algorithm.
- Workloads: shelf `catalog` (primary), image catalog (transfer), catalog route
  (guard); `catalog-ideal` is measured alongside for information.
- Gates and decision rule: as in the [climb plan](../2026-11-27-solid-parity-climb/PLAN.md).

## Addendum, 11:25 EST, before the next measured launch

Exact per-phase timestamps on the device (React render, Yoga and text, restyle
check, field plan, apply) replaced CPU-profile estimates, and both earlier
candidates were rejected. Two more candidates:

3. Paragraph layout cache plus an ASCII break-finding fast path.
4. Restyle check and field walk limited to the nodes React changed.

Candidate 3 is judged by the original rule. Candidate 4 can only help apps that
render just what changed, so it is judged on `catalog-ideal` instead: at least
1.5 ms saved there (two launches each, both orders), `catalog` not worse by more
than 1 ms, no p95 worse by more than 3 ms, and all gates.

## Addendum, 12:05 EST, before candidate 5's first measured launch

5. Automatic early presentation: a `Pressable` whose style function differs
   between focused and resting only in `backgroundColor` has its highlight
   swap written in the same native transaction as `gainFocus`, as the opt-in
   `unstable_tvFocusPresentation` path already does.

Its primary metric is new: key-down to the first completed swap after the key
(when the screen first changes), from the trace timeline, later moves, on the
shelf `catalog`. Accept when that median improves by at least 1.5 ms, the
existing endpoint (swap after the move's last commit) is not worse by more
than 1 ms on either workload, no p95 is worse by more than 3 ms, and all gates
pass.
