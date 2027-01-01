# Adapter tour on a Roku Ultra, 2026-11-29

One screen ([`benchmarks/consumers/Adapters.tsx`](https://github.com/react-native-roku/react-native-roku/blob/fa508861b61e0eff19c9a7f7b2b410af622ff839/benchmarks/consumers/Adapters.tsx))
calls library adapters the way an app would and shows each result as a line of
text. The `adapters` journey in
[`benchmarks/consumers/replay.mjs`](https://github.com/react-native-roku/react-native-roku/blob/fa508861b61e0eff19c9a7f7b2b410af622ff839/benchmarks/consumers/replay.mjs) reads the 23
lines from the scene, takes a screenshot to check three drawings by their pixels
([`tourPixels.mjs`](https://github.com/react-native-roku/react-native-roku/blob/fa508861b61e0eff19c9a7f7b2b410af622ff839/benchmarks/consumers/tourPixels.mjs)), records the 26 results
and fails on any `FAIL`. It also requires the Reanimated box to end 200 px wide.

Device: Roku Ultra 4850X, firmware 16.0.4, 1080p UI. Each run sideloaded the
fixture, waited for the results and restored the lab's idle channel.

## What each check does

| Check                  | Module                                      | Passes when                                                                                                                           |
| ---------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `async-storage`        | `@react-native-async-storage/async-storage` | `setItem`, `getItem` and `removeItem` round-trip a value and remove it                                                                |
| `netinfo`              | `@react-native-community/netinfo`           | `NetInfo.fetch()` resolves with `isConnected: true`                                                                                   |
| `device-info`          | `react-native-device-info`                  | `getBrand()` is `Roku` and `getModel()` is not empty                                                                                  |
| `localize`             | `react-native-localize`                     | `getLocales()[0].languageTag` and `getTimeZone()` are not empty                                                                       |
| `expo-crypto`          | `expo-crypto`                               | `randomUUID()` is a version 4 UUID and `getRandomBytes(16)` has 16 bytes                                                              |
| `expo-secure-store`    | `expo-secure-store`                         | `setItemAsync`, `getItemAsync` and `deleteItemAsync` round-trip a value                                                               |
| `expo-device`          | `expo-device`                               | `brand` is `Roku`, `deviceType` is `DeviceType.TV`, `modelName` is not empty                                                          |
| `expo-application`     | `expo-application`                          | `applicationName` is not empty                                                                                                        |
| `expo-localization`    | `expo-localization`                         | `getLocales()[0].languageCode` is not empty                                                                                           |
| `expo-constants`       | `expo-constants`                            | `Constants.nativeAppVersion` is not empty                                                                                             |
| `safe-area`            | `react-native-safe-area-context`            | `useSafeAreaInsets()` under `SafeAreaProvider` gives four finite numbers                                                              |
| `fast-image`           | `react-native-fast-image`                   | a packaged image's `onLoad` fires                                                                                                     |
| `d11-fast-image`       | `@d11/react-native-fast-image`              | a packaged image's `onLoad` fires                                                                                                     |
| `expo-image`           | `expo-image`                                | a packaged image's `onLoad` fires                                                                                                     |
| `reanimated`           | `react-native-reanimated`                   | `withTiming` finishes with the shared value at its target                                                                             |
| `worklets`             | `react-native-worklets`                     | `scheduleOnRN` from that animation's finish callback reaches the app                                                                  |
| `expo`                 | `expo`                                      | an `EventEmitter` event re-renders a `useEvent` reader with its payload                                                               |
| `svg`                  | `react-native-svg`                          | screenshot: the circle's centre has its fill, the box's corner the background                                                         |
| `linear-gradient`      | `react-native-linear-gradient`              | screenshot: 10% down is near the first colour and 90% down near the last                                                              |
| `expo-linear-gradient` | `expo-linear-gradient`                      | screenshot: 10% down is near the first colour and 90% down near the last                                                              |
| `expo-font`            | `expo-font`                                 | `useFonts` reports the packaged Inter family and a face loaded, and `isLoaded` of an unpackaged name is false                         |
| `expo-splash-screen`   | `expo-splash-screen`                        | `preventAutoHideAsync` at load resolves true (it holds the launch beacon; see [launch beacon](../2026-11-30-launch-beacon/README.md)) |
| `expo-keep-awake`      | `expo-keep-awake`                           | `useKeepAwake` renders and `isAvailableAsync` resolves false                                                                          |
| `expo-web-browser`     | `expo-web-browser`                          | `openBrowserAsync` rejects with `C21_WEB_BROWSER`                                                                                     |
| `flash-list`           | `@shopify/flash-list`                       | a horizontal FlashList calls `onLoad` and its first tiles are in the scene                                                            |
| `expo-asset`           | `expo-asset`                                | `Asset.loadAsync` of the packaged cover image resolves to a downloaded `pkg:/images/` asset                                           |

## Runs

| Build                                                                      | Result                     | Summary                                    |
| -------------------------------------------------------------------------- | -------------------------- | ------------------------------------------ |
| Released 1.0.0-rc.4 archive `95ec6337…0a16` (commit `e0894c2`)             | 19 of 20; `netinfo` failed | [rc4-summary.json](rc4-summary.json)       |
| `maturity/next` snapshot `9eadc365…21dd` (commit `6e92d21`, unreleased)    | 20 of 20                   | [branch-summary.json](branch-summary.json) |
| `maturity/next` snapshot at `27ff01a` (unreleased, with `expo-font`)       | 21 of 21                   | not kept                                   |
| `maturity/next` snapshot at `dea5761` (unreleased, with the Expo adapters) | 24 of 24                   | not kept                                   |
| `maturity/next` snapshot at `c5f9ba3` (unreleased, with FlashList)         | 25 of 25                   | not kept                                   |
| `maturity/next` snapshot at `e424358` (unreleased, with expo-asset)        | 26 of 26                   | not kept                                   |
| Released 1.0.0-rc.5 archive `38abc69e…30d6` (commit `7b65efc`), 2026-11-30 | 26 of 26                   | [rc5-summary.json](rc5-summary.json)       |

[`rc4-drawings.jpg`](rc4-drawings.jpg) is the part of the rc.4 run's screenshot with the
gradients, the SVG and the images; the full screenshot is not kept in git. A first version of the tour (the first 12 checks only) ran earlier the
same evening with the same results for those checks. The last six rows were added later the
same night; rc.4 has none of those adapters, so its runs have 20 checks. The 300 ms Reanimated
animation reported its finish after about 600 ms on both builds.

On rc.4, `NetInfo.fetch()` resolved with the "unknown" state
(`isConnected: null`): the app called it while mounting, before the device
reported its network, which it does just after startup. Commit `72bdef1` makes
`fetch`, `refresh` and a listener's first call wait for that report (at most 5
seconds), as on Android and iOS; the branch run passes.

The rc.4 run is the source of the module device record
[`compatibility/device-records/1.0.0-rc.4.json`](../../../../compatibility/device-records/1.0.0-rc.4.json),
written by `pnpm release:device-record` from rc.4's device evidence, the
released archive and this run. It gives nineteen modules a record and keeps
NetInfo `"pending"`. The record's `resultSha256` (`1b9e3119…5ae8`) is the hash
of the run's original one-line `summary.json`; the copy here is formatted for
reading. The branch run's original hash is `6897c856…5d64`.

The rc.5 run, on the archive that `release.yml` packed from `v1.0.0-rc.5`, is
the source of
[`compatibility/device-records/1.0.0-rc.5.json`](../../../../compatibility/device-records/1.0.0-rc.5.json).
Every check passed, NetInfo included (`PASS ethernet`), so 26 modules have a
record. Its `resultSha256` is `9f820635…0d11`.

An early attempt failed with `Duplicate native view identity tour-fast-image`:
the fixture gave the FastImage and its result line the same `nativeID`. That
was a fixture bug, and the error named the identity, so it was quick to find.

## Rerun

```sh
node benchmarks/consumers/prepare.mjs react-native-roku-X.tgz build-dir adapters
node benchmarks/navigation/lab.mjs adapters react build-dir/fixture.zip ROLLBACK.zip run-dir
```
