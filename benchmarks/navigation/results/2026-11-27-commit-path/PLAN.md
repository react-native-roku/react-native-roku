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
