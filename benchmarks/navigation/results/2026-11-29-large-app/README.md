# A 1,500-module app on a Roku Ultra, 2026-11-29

[`benchmarks/consumers/largeApp.mjs`](../../../consumers/largeApp.mjs) writes an
app of 1,500 modules (1.9 MB of TypeScript): 40 screens imported by one
navigator table, 500 components, 160 hooks, 360 utilities, 240 StyleSheet
modules and 196 data modules that build their lists when they load. The
`large` fixture builds it with the default esbuild bundler. The JavaScript is
2.0 MB, against 0.66 MB for the dense settings fixture.

Device: Roku Ultra 4850X, firmware 16.0.4. Runtime: the `maturity/next`
snapshot at commit `3358731` (unreleased).

## Cold start

`benchmarks/startup.mjs`, two blocks of three launches each, alternating with
the starter. Both builds had the startup phase markers (`RNR_STARTUP_TRACE=1`).
Medians:

| App             | AppLaunchComplete | Main to host ready | Launch chain | Frozen |
| --------------- | ----------------: | -----------------: | -----------: | -----: |
| Starter (hello) |          1,955 ms |           1,736 ms |     1,157 ms |    0/6 |
| Large app       |          4,620 ms |           4,410 ms |     2,335 ms |    0/6 |

Every launch was within 65 ms of its median. Where the extra 2.7 s goes:

| Phase                                                 | Starter | Large app |
| ----------------------------------------------------- | ------: | --------: |
| Main to the host starting (loading the JavaScript)    |  838 ms |  1,999 ms |
| Evaluating the app's modules (`app-load` to `render`) |    2 ms |    812 ms |
| Rendering the first screen                            |  205 ms |    285 ms |
| Laying out the first screen (Yoga)                    |  306 ms |    906 ms |

Sideloaded channels cannot ship Hermes bytecode (the Ultra refuses it), so the
device parses all 2.0 MB at launch. With esbuild, every module the entry
imports is evaluated before the first render; the navigator imports all 40
screens, so all 1,500 modules run. Metro with inline requires (the default for
Roku builds) evaluates a module when it is first used.

`benchmarks/compare.mjs` now cold-starts this app with the starter and fails
when its median from Main to host ready is over 5,500 ms.

## First screens

The `large` journey (`benchmarks/consumers/replay.mjs`) waits for "Large app
ready" with the first card focused, then opens two screens from the navigator.
Each step must finish within 2,500 ms, including ECP polling.

| Step            |     Time |
| --------------- | -------: |
| Screen 1 opened | 1,109 ms |
| Screen 2 opened |   864 ms |

## With the inlined Yoga build

Commit `d537dcf` loads a Yoga build with its float-bit helper calls inlined
(`scripts/derive-yoga.mjs`). The same two-block comparison against the build
above (both traced):

| Build               | AppLaunchComplete | Main to host ready | First layout |
| ------------------- | ----------------: | -----------------: | -----------: |
| `3358731`           |          4,615 ms |           4,421 ms |       903 ms |
| `d537dcf` (inlined) |          4,517 ms |           4,321 ms |       809 ms |
