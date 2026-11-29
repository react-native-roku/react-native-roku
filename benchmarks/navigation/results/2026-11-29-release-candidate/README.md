# Release candidate 1.0.0-rc.1, November 29, 2026

Roku Ultra 4850X, Roku OS 16.0.4, SDK 2.19.1. Branch `release/1.0`. Raw results
are outside the repository, in `.local/release-1.0-20261129/` of the
standalone checkout. The soaks below ran on `af235da`, the release branch
before the last review fixes, which change only the React Navigation adapters,
`Animated` listeners and the build's subpath check; the release archive's own
checks are listed under [Release archive](#release-archive).

## Residency soak

The public initializer's catalog, 600 rounds of mixed navigation (grid edges,
the disabled card, row eviction, Detail and Back, the modal): 14,400 remote
inputs in 38 minutes, every round completed.

| Rounds | Inputs | Resident memory | SceneGraph nodes | Mounted cards | Key to observed (median) |
| -----: | -----: | --------------: | ---------------: | ------------: | -----------------------: |
|      0 |      0 |          47 MiB |              180 |            20 |                        — |
|     40 |    960 |          68 MiB |            1,091 |            32 |                  52.7 ms |
|    120 |  2,880 |          69 MiB |            1,113 |            32 |                  53.0 ms |
|    240 |  5,760 |          69 MiB |              758 |            32 |                  52.9 ms |
|    360 |  8,640 |          69 MiB |              736 |            32 |                  53.0 ms |
|    480 | 11,520 |          69 MiB |            1,223 |            32 |                  53.1 ms |
|    600 | 14,400 |          69 MiB |            1,201 |            32 |                  53.5 ms |

Memory stopped growing by round 40 and stayed at 69 MiB; the previous release
candidate (`8a90777`) rose from 62 to 218 MiB in the same soak. The device
reclaimed SceneGraph nodes in cycles, the mounted tree stayed constant and the
time from a key to its observed result did not drift.
