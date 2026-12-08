# Yoga 2.0.1 layout, November 28, 2026

Roku Ultra 4850X, Roku OS 16.0.4, SDK 2.19.1. The candidate is `perf/yoga2`
(Yoga 2.0.1's asm.js build vendored as `src/layout/yogaAssembly.mjs`, native
gaps, baseline lines laid out until they settle); the control is release
candidate `8a90777` (Yoga 1.10 from `yoga-layout-prebuilt`). Raw results are
outside the repository, in `.local/yoga2-20261128/` of the campaign checkout.

## Bundle and memory

| Starter           | Shipped JavaScript | Layout heap reserved |
| ----------------- | -----------------: | -------------------: |
| Release candidate |             902 KB |              128 MiB |
| Yoga 2.0.1        |             691 KB |               16 MiB |

The 2018 nbind build of Yoga was 885 KB of the 1.8 MB unminified application
bundle, about 350 KB minified. The reserved heap is Hermes' external memory at
host ready (`hermes_externalBytes` 134,221,828 against 16,781,455).

## Cold start

Two alternating blocks of six launches of each starter from Home, each closed
with Back (medians):

| Measure                                  | Release candidate | Yoga 2.0.1 |
| ---------------------------------------- | ----------------: | ---------: |
| `AppLaunchComplete` (Roku's launch time) |          5,449 ms |   2,921 ms |
| `AppLaunchChainComplete`                 |          3,930 ms |   1,644 ms |
| `Main` to `RNR_HOST_READY`               |          5,187 ms |   2,680 ms |

Startup phases of the Yoga 2 starter (fourteen launches built with the markers
that `RNR_STARTUP_TRACE=1` now adds; milliseconds from host creation):

| Phase                                              |       Median |
| -------------------------------------------------- | -----------: |
| Yoga's asm.js module loads                         | −702 to −460 |
| Services, device facts query, mount begins         |      0 → 121 |
| Native root and web runtime                        |    121 → 254 |
| React's first render (`root.render`)               |    258 → 679 |
| First commit applied (layout, text, native writes) |   679 → 1406 |

The device facts query takes about 30 ms, so starting it in parallel with the
mount saved 8 ms and was dropped. The first commit (727 ms), the first render
(420 ms) and module evaluation before the host (about 700 ms, Yoga 240 ms of it)
are the remaining startup work.

## Where the start goes

Later traced builds (`a70509b` and the diagnostics noted below, the same
starter) divide the rest of the start. Times are from the `Main` line on the
console clock, medians of three to ten launches:

| Point                                                   | After `Main` |
| ------------------------------------------------------- | -----------: |
| The bundle's first statement runs (engine start, parse) |       374 ms |
| Yoga begins loading (modules before it: 182 ms)         |       556 ms |
| Yoga loaded                                             |       796 ms |
| Host created (module evaluation after Yoga: 460 ms)     |     1,260 ms |
| First commit applied (`RNR_HOST_READY`)                 |     2,667 ms |

Module initialization, timed by instrumenting esbuild's lazy module wrappers
(inclusive of nested modules): creating the reconciler (`react-reconciler`'s
factory, called from `SceneRoot.ts`) 120 ms, the `react-native` barrel 97 ms
(it initializes every component module, used or not), `AppRegistry` with
React 27 ms, and nothing else above 20 ms.

The first commit starts inside React's render, 601 ms after host creation,
and is applied at 1,407 ms (Yoga's two stages from a diagnostic build):

| Stage                                             |   Time |
| ------------------------------------------------- | -----: |
| Layout inputs and font requests                   |  44 ms |
| The rest of React's render and commit             |  34 ms |
| Waiting for the six fonts the screen uses         | 122 ms |
| Yoga: creating 9 nodes and writing their styles   | 127 ms |
| Yoga: `calculateLayout` (text measurement: 38 ms) | 290 ms |
| The rest of the layout pass                       |  43 ms |
| Field planning                                    |  77 ms |
| Native writes                                     |  67 ms |

Yoga's share is mostly Hermes compiling Yoga's code the first time it runs.
A diagnostic build that lays out a throwaway tree right after Yoga loads cuts
the first commit's Yoga work from about 420 to 50 ms, but the warm-up itself
takes 540 ms. Run during the font wait instead, it takes 507 ms and saves
nothing (first commit applied at 1,433 ms after host creation against
1,415 ms). There is no idle time on the main thread long enough to hide the
compilation.

Roku loads a font only after the JavaScript task that attached its Label ends.
The first font was measurable 41 ms after its Label was attached, the next five
together about 98 ms after theirs. Two changes that targeted the wait measured
no difference over ten launches each: starting each label's font as React
creates the label (all fonts ready at 803 ms after host creation against
801 ms, since React's first render and commit are one task), and polling for
readiness every 16 ms instead of backing off (805 against 806 ms). Neither was
kept.

The final program also carries 10 modules twice (about 18.5 KB), once in the
application bundle and once in the SDK's build of the generated host, and the
SDK's Solid renderer (about 22 KB), which a React app does not use.

### Bytecode

The SDK compiles store packages to Hermes bytecode with `rk build --compile-ts`.
The Ultra refuses to run bytecode from a developer channel ("Compiled hbc not
permitted"; the SDK names the `rsg_typescript` device token), so no bytecode
start has been measured. The SDK's `hermesc` also rejected the program
outright: it does not accept regular expression property escapes (`\p{...}`),
which Roku's on-device Hermes does. The grapheme pattern is now built at
run time (`479cc67`, checked on the Ultra with combining marks, an emoji
modifier and a flag), and the SDK consumer lane compiles every build with
`hermesc`. `benchmarks/bytecode.mjs` converts a built ZIP to bytecode as the
SDK would (735 KB of bytecode for the starter); a beta channel made from it is
the way to measure the start a store build gets.

## Focus moves

Lab A/B against the release candidate's own fixtures, shelf eight launches and
holdout four, alternating C B B C (key-down to completed swap, medians of
per-launch medians and p95s):

| Screen                  | Release candidate | Yoga 2.0.1 |
| ----------------------- | ----------------: | ---------: |
| Shelf, median           |           6.37 ms |    6.45 ms |
| Holdout, median         |           8.88 ms |    8.73 ms |
| Holdout, p95 (new rows) |          156.8 ms |   144.7 ms |

The holdout's slowest move, which mounts new FlatList rows, is 12 ms faster. The
other differences are within launch-to-launch variation.

## Residency soak

600 rounds of the public catalog's mixed navigation (14,400 inputs) completed in
37.8 minutes. Resident memory rose from 47 MiB to 74 MiB in the first 50 rounds
and stayed between 77.0 and 77.6 MiB to the end; SceneGraph nodes were reclaimed
in cycles and 32 cards stayed mounted. The release candidate's soak of the same
600 rounds took 51 minutes and settled near 218 MiB.

## Gates, clipping and video

All five device gates passed (smoke, image catalog, settings, saved settings
across cold launches, the 64-card deep route). The physical clipping check
passed all 24 paired corner observations on the Yoga 2 runtime. The new video
journey (`benchmarks/media`) passed all 32 steps for HLS and MP4. `pnpm check`,
including every packed qualification lane, passed.

## Layout differences

Yoga 2 sizes a line aligned by baseline from a pass that leaves the items'
descent out, and its result depends on what earlier calculations left in the
nodes (Yoga 3.2.1 does the same). The layout tree lays such a line out from
scratch and again until it stops moving, which gives ascent plus descent, as
Yoga 1.10 and CSS do, in fresh and incremental trees alike. Gaps are Yoga's own,
so wrapped gaps work in every direction and alignment.

## Launch freezes

A Roku that stops starting developer channels (the channel comes to the
foreground, compiles and never runs `Main` until a reboot) interrupted several
device runs. `benchmarks/teardown.mjs` cycled channels from Home with Back exits
and counted launches whose scene never appeared:

| Condition                                                              | Launches | Froze |
| ---------------------------------------------------------------------- | -------: | ----: |
| React, plain, Solid and React with an earlier dispose; gaps 1.5, 0.5 s |      128 |     0 |
| React, Perfetto off, after a reboot (three rounds)                     |       36 |     0 |
| React, Perfetto enabled before each launch, recording session open     |       36 |     0 |
| React, Perfetto enabled before each launch, nothing reading the trace  |       20 |     2 |

The two freezes were launches 7 and 14: six launches after each reboot. Tracing
enabled for a channel lasts until the Roku reboots, and ECP has no request that
turns it off. Both cold-start freezes in the qualification runs came six launches
after their traced A/B. The lab now enables tracing only for journeys that record
it, and `compare.mjs` runs untraced steps first and reboots after the traced
ones; with that order a whole qualification ran without a freeze.

Exits are clean once tracing is off. Polling ECP every 50 ms, the Yoga 2
starter is reported gone 135 ms after Back and 12 to 24 ms after ECP
`exit-app`, both ending in `EXIT_USER_NAV` with `AppExitComplete` under 100 ms.
The 1.2 s `teardown.mjs` reported after Back is the cost of its own `chanperf`
and `sgnodes` queries, which take longer on a React tree, and the 5 s forced
close of SDK channels measured on November 27 came from runs with tracing on.
Letting the host dispose before `Main` returns (branch `exp/orderly-exit`)
changed nothing measurable and added about 60 ms to a Back exit, so it is not
part of this candidate.
