# Adapter tour on a Roku Ultra, 2026-11-29

One screen ([`benchmarks/consumers/Adapters.tsx`](../../../consumers/Adapters.tsx))
calls twelve library adapters the way an app would, in a mount effect, and shows
each result as a line of text. The `adapters` journey in
[`benchmarks/consumers/replay.mjs`](../../../consumers/replay.mjs) reads the lines
from the scene, records each result and fails on any `FAIL`.

Device: Roku Ultra 4850X, firmware 16.0.4, 1080p UI. Each run sideloaded the
fixture, waited for the results and restored the lab's idle channel.

## What each check does

| Check               | Module                                      | Passes when                                                                     |
| ------------------- | ------------------------------------------- | ------------------------------------------------------------------------------- |
| `async-storage`     | `@react-native-async-storage/async-storage` | `setItem`, `getItem` and `removeItem` round-trip a value and remove it          |
| `netinfo`           | `@react-native-community/netinfo`           | `NetInfo.fetch()` resolves with `isConnected: true`                             |
| `device-info`       | `react-native-device-info`                  | `getBrand()` is `Roku` and `getModel()` is not empty                            |
| `localize`          | `react-native-localize`                     | `getLocales()[0].languageTag` and `getTimeZone()` are not empty                 |
| `expo-crypto`       | `expo-crypto`                               | `randomUUID()` is a version 4 UUID and `getRandomBytes(16)` has 16 bytes        |
| `expo-secure-store` | `expo-secure-store`                         | `setItemAsync`, `getItemAsync` and `deleteItemAsync` round-trip a value         |
| `expo-device`       | `expo-device`                               | `brand` is `Roku`, `deviceType` is `DeviceType.TV` and `modelName` is not empty |
| `expo-application`  | `expo-application`                          | `applicationName` is not empty                                                  |
| `expo-localization` | `expo-localization`                         | `getLocales()[0].languageCode` is not empty                                     |
| `expo-constants`    | `expo-constants`                            | `Constants.nativeAppVersion` is not empty                                       |
| `safe-area`         | `react-native-safe-area-context`            | `useSafeAreaInsets()` under `SafeAreaProvider` gives four finite numbers        |
| `fast-image`        | `react-native-fast-image`                   | a packaged image's `onLoad` fires                                               |

The same screen draws a `react-native-linear-gradient` and an
`expo-linear-gradient` gradient and a `react-native-svg` circle. The journey
checks that their nodes are in the scene, not their pixels, so those modules get
no device record from it.

## Runs

| Build                                                                   | Result                        | Summary                                    |
| ----------------------------------------------------------------------- | ----------------------------- | ------------------------------------------ |
| Released 1.0.0-rc.4 archive `95ec6337…0a16` (commit `e0894c2`)          | 11 of 12; `netinfo` failed    | [rc4-summary.json](rc4-summary.json)       |
| `maturity/next` snapshot `a76fda26…e5c2` (commit `3358731`, unreleased) | 12 of 12, results in 1,077 ms | [branch-summary.json](branch-summary.json) |

On rc.4, `NetInfo.fetch()` resolved with the "unknown" state
(`isConnected: null`): the app called it while mounting, before the device
reported its network, which it does just after startup. Commit `72bdef1` makes
`fetch`, `refresh` and a listener's first call wait for that report (at most 5
seconds), as on Android and iOS; the branch run passes.

The rc.4 run is the source of the module device record
[`compatibility/device-records/1.0.0-rc.4.json`](../../../../compatibility/device-records/1.0.0-rc.4.json),
written by `pnpm release:device-record` from rc.4's device evidence, the
released archive and this run. It gives eleven modules a record and keeps
NetInfo `"pending"`. The record's `resultSha256` (`3dc395c2…cbeb`) is the hash of
the run's original one-line `summary.json`; the copy here is formatted for
reading. The branch run's original hash is `93d61386…8e86`.

An earlier attempt failed with `Duplicate native view identity tour-fast-image`:
the fixture gave the FastImage and its result line the same `nativeID`. That was
a fixture bug, and the error named the identity, so it was quick to find.

## Rerun

```sh
node benchmarks/consumers/prepare.mjs react-native-roku-X.tgz build-dir adapters
node benchmarks/navigation/lab.mjs adapters react build-dir/fixture.zip ROLLBACK.zip run-dir
```
