# Roku Ultra race scorecard

The planned race admitted 48 distinct unmarked launches and 888 scored moves. Excluded or replaced attempts totaled 0. The first launch started at 05:34:30 EST after a launcher restart before any device traffic.

The same-artifact catalog confirmation added 8 distinct launches, 56 scored moves and 0 excluded or replaced attempts.

Each pair uses separate fresh launches. The endpoint is device key-down to the first completed SDK swap of a render begun after all required native updates. The shelf requires both highlights, focus, the full title and scroll. The catalog also requires the visible rows. Separate BrightScript probes establish the required applies. First-visible pixels remain unmeasured.

## Absolute React-minus-Solid gaps

The parity targets are 2 ms at the median and 3 ms at p95. Each range spans two fresh launch pairs.

| React build       | Workload      | Launch order | Median gap ms |  p95 gap ms |
| ----------------- | ------------- | ------------ | ------------: | ----------: |
| Directional trial | Shelf         | React first  |   16.04–16.74 | 17.96–20.65 |
| Directional trial | Shelf         | Solid first  |   14.79–15.95 | 19.02–19.75 |
| Directional trial | Image catalog | React first  |   19.68–22.25 | 30.43–30.69 |
| Directional trial | Image catalog | Solid first  |   17.37–21.76 | 22.93–29.46 |
| Retained React    | Shelf         | React first  |   14.81–17.11 | 19.86–19.93 |
| Retained React    | Shelf         | Solid first  |   15.13–17.79 | 18.92–20.35 |
| Retained React    | Image catalog | React first  |   17.49–18.93 | 27.74–38.09 |
| Retained React    | Image catalog | Solid first  |   20.12–24.32 | 40.80–42.26 |

## Per-launch results

The launch statistics and matched-move savings answer different questions. Each holdout launch has seven samples, so its p95 equals its worst. [Individual Down samples and shelf strata](race-scorecard.json)

### Retained React and Directional trial on the 24-card shelf

All values are in milliseconds. Each launch column shows median / p95 / worst.

| Block order                        |        Retained React |     Directional trial | Matched median saved by Directional trial |
| ---------------------------------- | --------------------: | --------------------: | ----------------------------------------: |
| Retained React → Directional trial | 29.30 / 38.16 / 40.20 | 29.20 / 38.92 / 40.33 |                                     -0.20 |
| Directional trial → Retained React | 30.07 / 38.43 / 40.28 | 29.30 / 38.45 / 41.33 |                                     +1.03 |
| Retained React → Directional trial | 29.46 / 40.66 / 42.88 | 29.52 / 38.51 / 39.44 |                                     +1.00 |
| Directional trial → Retained React | 29.98 / 41.03 / 42.17 | 28.90 / 37.77 / 41.87 |                                     +0.07 |

| Block | Stationary short | Stationary wrapping | Scrolling |
| ----- | ---------------: | ------------------: | --------: |
| 1     |            +0.68 |               -0.28 |     -0.82 |
| 2     |            +0.60 |               +1.43 |     +0.78 |
| 3     |            +0.83 |               -0.30 |     +1.23 |
| 4     |            +0.69 |               +0.53 |     -1.69 |

The second table gives matched-move median savings. The scorecard also has per-launch statistics for each group.

- Retained React same-build matched differences ranged 1.41–3.36 ms, with median 2.19 ms.
- Directional trial same-build matched differences ranged 2.56–4.41 ms, with median 3.34 ms.

### Retained React and Directional trial on the 48-row image catalog

All values are in milliseconds. Each launch column shows median / p95 / worst.

| Block order                        |        Retained React |     Directional trial | Matched median saved by Directional trial |
| ---------------------------------- | --------------------: | --------------------: | ----------------------------------------: |
| Retained React → Directional trial | 27.63 / 55.72 / 55.72 | 31.89 / 42.71 / 42.71 |                                     -1.23 |
| Directional trial → Retained React | 29.34 / 53.57 / 53.57 | 34.06 / 44.11 / 44.11 |                                     -2.27 |
| Retained React → Directional trial | 35.48 / 47.70 / 47.70 | 34.06 / 52.84 / 52.84 |                                     -1.05 |
| Directional trial → Retained React | 32.28 / 51.44 / 51.44 | 34.53 / 42.38 / 42.38 |                                     -1.40 |

| Block | First Down left / right | Later median left / right | Later worst left / right |
| ----- | ----------------------: | ------------------------: | -----------------------: |
| 1     |           55.72 / 42.71 |             27.41 / 31.54 |            31.48 / 33.68 |
| 2     |           53.57 / 44.11 |             28.71 / 33.03 |            33.42 / 36.51 |
| 3     |           47.70 / 52.84 |             34.97 / 33.70 |            41.00 / 37.24 |
| 4     |           51.44 / 42.38 |             31.60 / 31.75 |            32.59 / 42.05 |

The scorecard includes all seven Down samples for every launch.

- Retained React same-build matched differences ranged 2.13–9.06 ms, with median 3.42 ms.
- Directional trial same-build matched differences ranged 1.40–8.83 ms, with median 4.66 ms.

### Directional trial and Full-title Solid on the 24-card shelf

All values are in milliseconds. Each launch column shows median / p95 / worst.

| Block order                          |     Directional trial |      Full-title Solid | Matched median saved by Full-title Solid |
| ------------------------------------ | --------------------: | --------------------: | ---------------------------------------: |
| Directional trial → Full-title Solid | 29.15 / 38.29 / 39.97 | 12.42 / 17.64 / 18.36 |                                   +17.69 |
| Full-title Solid → Directional trial | 29.14 / 37.72 / 38.85 | 13.19 / 18.70 / 19.46 |                                   +16.82 |
| Directional trial → Full-title Solid | 28.42 / 36.94 / 38.18 | 12.38 / 18.98 / 20.43 |                                   +16.21 |
| Full-title Solid → Directional trial | 28.69 / 38.12 / 40.76 | 13.90 / 18.37 / 19.31 |                                   +16.34 |

| Block | Stationary short | Stationary wrapping | Scrolling |
| ----- | ---------------: | ------------------: | --------: |
| 1     |           +16.47 |              +17.78 |    +19.12 |
| 2     |           +19.03 |              +15.95 |    +18.74 |
| 3     |           +16.20 |              +15.28 |    +22.03 |
| 4     |           +16.02 |              +14.74 |    +18.58 |

The second table gives matched-move median savings. The scorecard also has per-launch statistics for each group.

- Directional trial same-build matched differences ranged 2.96–3.56 ms, with median 3.31 ms.
- Full-title Solid same-build matched differences ranged 1.67–2.75 ms, with median 2.07 ms.

### Directional trial and Full-title Solid on the 48-row image catalog

All values are in milliseconds. Each launch column shows median / p95 / worst.

| Block order                          |     Directional trial |      Full-title Solid | Matched median saved by Full-title Solid |
| ------------------------------------ | --------------------: | --------------------: | ---------------------------------------: |
| Directional trial → Full-title Solid | 33.41 / 53.61 / 53.61 | 13.73 / 23.18 / 23.18 |                                   +17.37 |
| Full-title Solid → Directional trial | 33.84 / 44.03 / 44.03 | 12.08 / 21.09 / 21.09 |                                   +22.96 |
| Directional trial → Full-title Solid | 35.56 / 49.00 / 49.00 | 13.32 / 18.32 / 18.32 |                                   +22.16 |
| Full-title Solid → Directional trial | 31.38 / 50.28 / 50.28 | 14.00 / 20.83 / 20.83 |                                   +19.38 |

| Block | First Down left / right | Later median left / right | Later worst left / right |
| ----- | ----------------------: | ------------------------: | -----------------------: |
| 1     |           53.61 / 15.58 |             32.36 / 13.59 |            36.55 / 23.18 |
| 2     |           44.03 / 15.13 |             33.47 / 11.82 |            35.04 / 21.09 |
| 3     |           49.00 / 12.80 |             35.52 / 13.83 |            38.32 / 18.32 |
| 4     |           50.28 / 10.55 |             30.47 / 14.09 |            35.32 / 20.83 |

The scorecard includes all seven Down samples for every launch.

- Directional trial same-build matched differences ranged 2.49–4.47 ms, with median 2.81 ms.
- Full-title Solid same-build matched differences ranged 0.61–2.14 ms, with median 1.59 ms.

### Retained React and Full-title Solid on the 24-card shelf

All values are in milliseconds. Each launch column shows median / p95 / worst.

| Block order                       |        Retained React |      Full-title Solid | Matched median saved by Full-title Solid |
| --------------------------------- | --------------------: | --------------------: | ---------------------------------------: |
| Retained React → Full-title Solid | 29.16 / 38.07 / 42.57 | 14.35 / 18.21 / 18.62 |                                   +18.05 |
| Full-title Solid → Retained React | 28.20 / 37.58 / 37.93 | 13.06 / 18.66 / 21.34 |                                   +16.77 |
| Retained React → Full-title Solid | 31.91 / 38.14 / 38.23 | 14.80 / 18.21 / 20.41 |                                   +17.55 |
| Full-title Solid → Retained React | 30.65 / 38.20 / 39.95 | 12.85 / 17.85 / 19.16 |                                   +16.90 |

| Block | Stationary short | Stationary wrapping | Scrolling |
| ----- | ---------------: | ------------------: | --------: |
| 1     |           +18.18 |              +12.37 |    +22.15 |
| 2     |           +17.98 |              +14.99 |    +18.91 |
| 3     |           +17.26 |              +18.05 |    +17.24 |
| 4     |           +15.46 |              +15.58 |    +23.17 |

The second table gives matched-move median savings. The scorecard also has per-launch statistics for each group.

- Retained React same-build matched differences ranged 2.64–3.53 ms, with median 3.14 ms.
- Full-title Solid same-build matched differences ranged 1.48–2.64 ms, with median 1.72 ms.

### Retained React and Full-title Solid on the 48-row image catalog

All values are in milliseconds. Each launch column shows median / p95 / worst.

| Block order                       |        Retained React |      Full-title Solid | Matched median saved by Full-title Solid |
| --------------------------------- | --------------------: | --------------------: | ---------------------------------------: |
| Retained React → Full-title Solid | 30.89 / 58.93 / 58.93 | 13.40 / 20.84 / 20.84 |                                   +18.03 |
| Full-title Solid → Retained React | 37.85 / 56.93 / 56.93 | 13.53 / 14.68 / 14.68 |                                   +24.39 |
| Retained React → Full-title Solid | 32.10 / 49.23 / 49.23 | 13.17 / 21.49 / 21.49 |                                   +19.62 |
| Full-title Solid → Retained React | 35.56 / 59.12 / 59.12 | 15.44 / 18.32 / 18.32 |                                   +22.44 |

| Block | First Down left / right | Later median left / right | Later worst left / right |
| ----- | ----------------------: | ------------------------: | -----------------------: |
| 1     |           58.93 / 12.88 |             30.20 / 13.43 |            35.01 / 20.84 |
| 2     |           56.93 / 14.68 |             36.73 / 13.48 |            40.81 / 14.65 |
| 3     |           49.23 / 16.62 |             31.24 / 13.13 |            35.99 / 21.49 |
| 4     |           59.12 / 15.44 |             32.81 / 15.29 |            39.36 / 18.32 |

The scorecard includes all seven Down samples for every launch.

- Retained React same-build matched differences ranged 1.13–6.56 ms, with median 3.52 ms.
- Full-title Solid same-build matched differences ranged 0.70–2.52 ms, with median 1.68 ms.

### Confirmation of Retained React and Directional trial on the 48-row image catalog

All values are in milliseconds. Each launch column shows median / p95 / worst.

| Block order                        |        Retained React |     Directional trial | Matched median saved by Directional trial |
| ---------------------------------- | --------------------: | --------------------: | ----------------------------------------: |
| Retained React → Directional trial | 35.91 / 52.91 / 52.91 | 35.57 / 43.57 / 43.57 |                                     +2.29 |
| Directional trial → Retained React | 28.11 / 53.24 / 53.24 | 35.84 / 51.26 / 51.26 |                                     -5.68 |
| Retained React → Directional trial | 36.58 / 49.83 / 49.83 | 29.35 / 51.34 / 51.34 |                                     +1.59 |
| Directional trial → Retained React | 31.59 / 51.30 / 51.30 | 30.87 / 45.75 / 45.75 |                                     +3.93 |

| Block | First Down left / right | Later median left / right | Later worst left / right |
| ----- | ----------------------: | ------------------------: | -----------------------: |
| 1     |           52.91 / 43.57 |             34.34 / 33.88 |            40.82 / 36.19 |
| 2     |           53.24 / 51.26 |             27.67 / 33.02 |            31.29 / 41.24 |
| 3     |           49.83 / 51.34 |             35.65 / 29.18 |            39.65 / 38.07 |
| 4     |           51.30 / 45.75 |             30.65 / 29.26 |            32.53 / 39.91 |

The scorecard includes all seven Down samples for every launch.

- Retained React same-build matched differences ranged 1.48–8.36 ms, with median 4.17 ms.
- Directional trial same-build matched differences ranged 1.70–5.27 ms, with median 2.64 ms.

## Catalog runtime intervals

The table shows descriptive medians of launch-level measurements from 32 distinct ordinary catalog launches. Later-Down values use each launch's median of six moves.

| Build             | Launches | First key to program receipt | First receipt to focus start | Later receipt to focus start | Later focus apply to required submit | Later eligible render to completed swap |
| ----------------- | -------: | ---------------------------: | ---------------------------: | ---------------------------: | -----------------------------------: | --------------------------------------: |
| Retained React    |       12 |                      2.10 ms |                     27.88 ms |                      0.92 ms |                             27.68 ms |                                 0.73 ms |
| Directional trial |       12 |                      1.73 ms |                     22.18 ms |                      0.89 ms |                             28.40 ms |                                 0.73 ms |
| Full-title Solid  |        8 |                      2.17 ms |                      5.34 ms |                      0.44 ms |                              4.81 ms |                                 1.29 ms |

The two retained CPU profiles contained 66 render samples attributed to anonymous function components. Generated-code positions in the exact packed bundle resolved 24 to `ImageComponent`, 20 to `ScrollViewLayer` and 5 to `ScrollView`. Seventeen remained unresolved. The same two captures had 23 named Pressable and 27 named `FlatListWindow` samples. Sample counts identify where to inspect inside render. Both packed wrappers call `useElement` before constructing their native host children. [Launch intervals and sampled component owners](catalog-runtime-budget.json)
