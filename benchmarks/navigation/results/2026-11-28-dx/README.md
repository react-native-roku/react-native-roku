# Existing React Native apps on Roku, November 28, 2026

Roku Ultra 4850X, Roku OS 16.0.4, SDK 2.19.1. The candidate is branch
`campaign/dx-20261128`; the control is `97c4a19`, the same line before this
work. Raw results are outside the repository, in `.local/dx-20261128/` of the
campaign checkout.

## An unmodified react-native-tvos screen

A react-native-tvos 0.86.2-0 app shaped like React Native's template
(`index.js` registering `App` under `app.json`'s name, npm, real `react-native`
in `node_modules`) ran on the Ultra after `react-native-roku add`,
`npm install`, `npm run roku:doctor` and `npm run roku:run`, with no change to
its source. What the device showed, before and after this work:

| Journey                                                                  | Before                                       | After                                                                                    |
| ------------------------------------------------------------------------ | -------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Right past the sixth card of a horizontal FlatList                       | Focus left the screen; the list did not move | The list scrolls the focused card into view                                              |
| Moving focus off a card whose focused style scales it                    | The old card stayed scaled                   | Scale returns to 1                                                                       |
| A `Button` (title at weight 500)                                         | Crash, `C04_FONT_FACE`                       | Draws with the nearest declared face                                                     |
| `Alert.alert` with Cancel, then Back                                     | No API                                       | Dialog shows; Back runs Cancel; focus returns to the opener                              |
| Four rows below the fold, focus to a card in the fourth                  | —                                            | The page scrolls down and the row scrolls across                                         |
| `TVFocusGuideView autoFocus` menu, Left from the content                 | No API                                       | Focus returns to the menu item that had it                                               |
| `onEndReached` while moving right through a row                          | Ignored                                      | The next page loaded (10 to 20 items)                                                    |
| A component that throws during a remote key                              | Channel closed (`EXIT_JAVASCRIPT_EXCEPTION`) | Error screen; Reload renders the app again                                               |
| `Switch`, `SectionList` of horizontal rows                               | Threw / no API                               | Toggle with Select; navigation into the fourth section                                   |
| `Animated.spring` focus scale (friction 5, tension 120)                  | Threw                                        | Sampled about every 30 ms: 1.0 to a 1.157 overshoot, settled at 1.12 by about 450 ms     |
| A plain `TextInput`: Right to it, Select, type "roku" through ECP, Back  | Not focusable                                | Keyboard dialog opens; each letter reaches `onChangeText`; Back keeps the text and focus |
| `run --watch`, edit and save                                             | No option                                    | Visible on the Ultra 15 s after saving                                                   |
| Two chained alerts (Sign out?, then Signed out), each closed with Select | Focus lost after the second                  | Focus back on the menu item that opened the first                                        |

`StatusBar`, `LogBox.ignoreLogs`, `useColorScheme`, `Platform.isTVOS` and a
module-scope `Dimensions.get` ran in the same app. A pnpm copy of the app built
after `add` (which set `nodeLinker: hoisted` and `allowBuilds`); it was not run
on the device. A build on Node 25 succeeded with the new warning.

## Libraries such apps use

The same app, with the imports a react-native-tvos app already has and no
Roku-specific code:

| Journey                                                                                                                            | Result on the Ultra                                                                                                                                                                                                    |
| ---------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `import Video from "react-native-video"`, HLS fixture, Pause, +10 s, switch to MP4, play to the end                                | `onLoadStart`, `onBuffer`, `onLoad` (duration 60), `onReadyForDisplay`, `onProgress`; Pause held; the paused seek reported `onSeek` and stayed paused; MP4 reloaded; `onEnd`                                           |
| `useNetInfo()` and a module-scope `NetInfo.addEventListener`                                                                       | Both reported `ethernet`, connected, internet reachable; the device's check took under 1 ms, after the startup reply                                                                                                   |
| `FastImage` (`resizeMode` cover) and `react-native-linear-gradient` (`useAngle`, 90°)                                              | The poster drew and `onLoad` reported 756×413, the PNG's size; the gradient drew left to right (screenshot)                                                                                                            |
| An unmodified React Navigation native-stack app (Home, Details, More; `react-native-gesture-handler` and `enableScreens` imported) | Before: nothing focused at launch, keys did nothing. After focus recovery: first item focused; each push focused the new screen; each Back popped one screen and refocused the opener; Back on Home closed the channel |
| `TextInput` typing through the keyboard dialog with focus recovery in place                                                        | The dialog kept focus while the app re-rendered; `roku` arrived; Back returned focus to the field                                                                                                                      |

| `react-native-device-info`, `react-native-localize`, `react-native-config` | `Ultra`, `4850X`, `Roku OS 16.0.4`, the app's title, version `0.0.1`, ID `dev` and Roku's client ID; `en-US`, `US/Eastern`; the `.env` values |

| `expo-video` (`useVideoPlayer` with `play()` in setup, `useEvent`), `expo-device`, `expo-application`, `expo-localization` | `readyToPlay`, playing, time updates, duration 60, Pause and Play; `TV`, `Ultra`, `16.0.4`, the app's title and version, `en-US`, `USD`, `US/Eastern` |

A build of the app with `react-native-splash-screen` imported printed a warning
naming the package, `src/App.tsx` and what to do on Roku (host only; the
package was not called on the device).

## Qualification

Each pass ran the device gates, cold starts of both starters, the HLS and MP4
video journey and the focus A/B (shelf eight launches, holdout four, C B B C):

| Pass | Candidate                                      | Gates       | Deep route | Video  | Frozen launches |
| ---- | ---------------------------------------------- | ----------- | ---------- | ------ | --------------- |
| 1    | the new APIs, no `sideEffects`                 | 4/4         | passed     | 32/32  | 0 of 24         |
| 2    | with `sideEffects` and the Image API           | smoke only¹ | passed     | 32/32  | 0 of 24         |
| 3    | final (`1a2b28f`)                              | 4/4         | passed     | 32/32  | 0 of 24         |
| 4    | libraries and focus recovery (`226e5e7`)       | 4/4         | passed     | 32/32² | 0 of 24         |
| 5    | review fixes (`5866f9b`), gates and video only | 4/4         | —          | 32/32  | —               |

¹ The image, settings and storage gates refused to start: Roku's Home screen,
where the lab rests between runs, was playing preview video, which the lab took
for an app's media session. `lab.mjs` now checks media only when a channel is in
front (`5a6acf3`); pass 3 ran the gates on the final candidate.

Pass 5 reran the gates and the video journey after the last review's fixes;
the unmodified React Navigation app then started focused, refocused each
opener on Back and closed from Home on the same build.

² The first video run refused to start: Home was playing preview video, which
the video journey also took for another app's session. It now checks as
`lab.mjs` does (`bcdd3c4`); the rerun on the same candidate passed 32 of 32.

## Bundle and cold start

The starter's program (the hello app, minified):

| Build                                                         |     Size |
| ------------------------------------------------------------- | -------: |
| Control                                                       | 688.2 KB |
| Pass 1 (every new module bundled into every app)              | 711.6 KB |
| With `"sideEffects"` declared, unused barrel modules left out | 672.8 KB |
| Final, the Alert dialog loaded only by apps that alert        | 642.3 KB |

Cold starts, twelve launches of each from Home (medians):

| Measure              |        Control |   Pass 1 |   Pass 2 |   Pass 3 |   Pass 4 |
| -------------------- | -------------: | -------: | -------: | -------: | -------: |
| `AppLaunchComplete`  | 2,887–2,964 ms | 3,066 ms | 2,924 ms | 2,804 ms | 2,830 ms |
| `Main` to host ready | 2,659–2,675 ms | 2,827 ms | 2,683 ms | 2,529 ms | 2,523 ms |

The control's range covers its four passes. Pass 4 adds the network check and
focus recovery to every app; the network check runs after the startup reply,
whose time (`facts`, 88 ms) did not change. Pass 1 was slower because the
`react-native` barrel initialized every module at launch, new ones included;
declaring side effects removed that, and the final candidate starts about
135 ms sooner than the control.

## Focus timing

Key-down to the completed swap after a move's last native update (means of
per-launch medians and p95s):

| Screen          |        Control |   Pass 1 |   Pass 2 |   Pass 3 |   Pass 4 |
| --------------- | -------------: | -------: | -------: | -------: | -------: |
| Shelf, median   |   6.11–6.40 ms |  6.56 ms |  6.31 ms |  6.43 ms |  6.53 ms |
| Shelf, p95      |   7.91–8.18 ms |  7.90 ms |  7.58 ms |  7.28 ms |  7.51 ms |
| Holdout, median |   8.30–9.71 ms | 10.28 ms | 10.89 ms |  9.30 ms |  9.49 ms |
| Holdout, p95    | 142.6–145.0 ms | 146.2 ms | 146.8 ms | 146.9 ms | 145.6 ms |

Passes 1 and 2 were slower on the holdout's scrolling moves only: the first
native transaction of a move that scrolled began about 3 ms later. A scroll
mounts rows, every new label resolves its font, and the nearest-face fallback
had made that resolution search the declared weights on every call. An exact
face is one lookup again (`1a2b28f`); in pass 3 the candidate's
per-launch holdout medians (9.92 and 8.68 ms) sit among the control's (8.81 and
9.46 ms). In pass 4 the control measured 6.39 and 9.09 ms; three of the
candidate's four shelf launches (6.27 to 6.43 ms) sat among the control's (6.35
to 6.45 ms) and one measured 7.05 ms, and its holdout launches (9.19 and
9.79 ms) straddled the control's (8.90 and 9.27 ms).

## Host evidence only

These have unit tests but did not run on the device: React Navigation's
JavaScript stack and bottom tabs, the `react-native-gesture-handler` handler
components, NetInfo link changes (the cable stayed in), react-native-video
audio-track selection and posters, the Image API changes
(`getSize`, `prefetch`, event shapes, `tintColor`), `Linking`, `I18nManager`,
`processColor`, keyboard events, long-press TV events, `VirtualizedList`,
`onStartReached`, `devices` beyond finding this one Ultra, and `add` on Yarn,
Bun and Expo projects.
