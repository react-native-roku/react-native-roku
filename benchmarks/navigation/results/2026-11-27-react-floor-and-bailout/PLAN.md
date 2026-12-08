# React floor and Pressable bailout plan

Written 2026-11-27 08:40 EST, before the first measured launch. Baseline:
`b97917c` on `perf/solid-parity-climb` (shelf 34.0 ms, Solid 5.1 ms).

## 1. Floor (exploratory measurement, no decision)

- Question: how fast is React on this runtime for the shelf interaction when
  the app itself avoids needless re-renders?
- Build a `catalog-ideal` shelf workload with exactly the same native tree,
  IDs and behaviour as `catalog`, but with memoized cards, stable callbacks and
  the title in its own component. Confirm the React Compiler prunes nothing.
- Measure `catalog`, `catalog-ideal` and Solid on the Roku Ultra with the same
  `warm` journey and endpoint as the climb (key-down to completed swap, later
  moves), four launches each, alternating, plus one CPU profile of
  `catalog-ideal`.
- Reading: `catalog` minus `catalog-ideal` bounds what a library-side bailout
  can recover; `catalog-ideal` minus Solid is runtime overhead that later work
  (layout, commit, native focus presentation) must remove.

## 2. Pressable bailout (decision)

- Change: `Pressable` skips re-rendering when nothing it renders has changed,
  even if the parent recreated its callbacks; handlers stay current.
- Gates: `pnpm check:fast`; semantic tests for stale handlers, style functions
  that read parent state, children, accessibility, disabled, refs, preferred
  focus and StrictMode; the climb's device gates (smoke, images, settings,
  settings-storage, deep-long).
- Decision rule: as in the climb plan. Shelf later-Down matched median improves
  by at least 1.5 ms in both orders, the image catalog median does not worsen by
  more than 1 ms, and no p95 worsens by more than 3 ms.
- Design: candidate and champion alternate, four and four on the shelf, two and
  two on the image catalog.
