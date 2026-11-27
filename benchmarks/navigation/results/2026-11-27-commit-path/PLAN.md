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

## Addendum, 14:20 EST, before candidate 6's first measured launch

6. Early presentation of opt-in labels with a fixed width and automatic
   height inside a fixed-size box (`unstable_tvFocusPresentation.label`),
   laid out at key time with the paragraph cache, on top of the accepted text
   cache and automatic highlight (branch `perf/present-label-v2`).

Measured on the shelf `catalog-presented` workload (the `catalog` screen plus
the opt-in prop) against Solid for information, and against the champion for
the decision. Accept when the `catalog-presented` first-swap median improves
by at least 1.5 ms against the same screen without the label change, the plain
`catalog` (no opt-in) is not worse by more than 1 ms on either endpoint, the
image catalog is not worse by more than 1 ms, no p95 is worse by more than
3 ms, and all gates pass.

## Addendum, 15:05 EST, before the next measured launches

The official full-state scorecard (`suite.py solid-report`) now scores builds
that complete a move in one native apply; the scorer change is in its own
commit. Its first run, on candidate 6, gave React 9.1–9.5 ms median against
Solid 14.3–16.2 ms on `catalog-presented`, with scrolling moves at 38–39 ms.

7. Idle prefetch of the directional neighbours' presentation titles.
8. Immediate native writes for non-animated `scrollTo` and FlatList scrolls.

Measured together (each is a separate commit; the stack is the candidate) with
the scorecard, four ABBA pairs per comparison, Solid as control, on
`catalog-presented` and plain `catalog`. Accept when the `catalog-presented`
React-minus-Solid p95 gap shrinks by at least 3 ms and its median gap does not
grow by more than 1 ms against candidate 6's scorecard, plain `catalog` does not
get worse by more than 1 ms on either statistic, and a separate full trial
against the champion passes all gates with no workload worse by more than 1 ms
at the median or 3 ms at p95.

## Addendum, 16:15 EST, before the next measured launches

Device traces showed why candidate 8 did not help: the immediate scroll write
joined a native transaction that stayed open until React's synchronous render
in the same task finished. Candidate 9 runs the app's focus handlers when focus
is observed and renders React's updates in the next task, so writes the
handlers make (the scroll) commit first.

Candidates 7, 8 and 9 are measured together as a stack on top of the branch
(text cache, automatic highlight, early title) with the scorecard, four ABBA
pairs per comparison. Accept when `catalog-presented` scrolling moves improve
by at least 10 ms at the median and the all-move p95 gap shrinks by at least
3 ms against candidate 6's scorecard; plain `catalog` is not worse by more
than 1 ms on either statistic; the image catalog, measured four and four, is
not worse by more than 1 ms; and all gates pass in a full trial against the
champion.

## Addendum, 16:45 EST, before the next measured launches

The scorecard showed the SDK transaction carrying the scroll still committed
at about 38 ms: the SDK commits a transaction in a microtask queued when it
opens, and the Roku runtime ran the zero-delay React render before that
microtask. Candidate 10 ends the focus handlers' transaction at once with the
SDK's `commitEarly`, which the SDK documents for unit tests only; this is a
production risk to resolve before release, recorded here before measurement.
The stack 7–10 is judged by the 16:15 rule.

## Addendum, 18:00 EST, release candidate

Candidate 10's `commitEarly` call is replaced by queuing React's render as a
microtask behind the SDK's own commit microtask (`310d444`), and two
deferred-render bugs found in review are fixed (`6725361`, `0006dae`).
Scorecard 5 (four ABBA pairs, same scorer and Solid reference as scorecard 4)
had already run on the replacement when this was written, so its judgement is
post hoc: keep the replacement if no `catalog-presented` move class is worse
than scorecard 4 by more than 1 ms at the median.

Rules for the release candidate (`7db8a1b` runtime, archive `391ff3e4`),
written while its gate trial was running and before any of its timing was
read: every gate passes (smoke, images, settings, settings storage, deep long
route); the shelf (4 + 4) and holdout (4 + 4) medians are not worse than the
champion (`82bae1e`) by more than 1 ms, and holdout p95 not by more than 3 ms;
a 100-round residency soak of the initializer catalog completes every round
with no failed input, and its SceneGraph node count and resident bytes stop
growing: the last checkpoint is within 10% of the 50-round checkpoint.

## Addendum, 18:27 EST, scroll indicator in the early write

The release candidate's first scrolling holdout move (Route 4) finished in
three native applies at 38–41 ms; host tests show the third is the scroll
indicator's opacity, written by React's render after the early scroll write.
`255c2ed` writes that opacity with the offset. Before its first measured
launch: accept when, against the release candidate's eight holdout launches,
the median of the Route 4 move across four launches drops by at least 8 ms, no
other holdout move's median is worse by more than 2 ms, and the holdout launch
median is not worse by more than 1 ms; the shelf after the last commit is not
worse than the champion by more than 1 ms; and every gate passes.
