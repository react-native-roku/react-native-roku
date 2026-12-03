# Roku channel certification

What a team needs to do, and what react-native-roku (rnr) does for it, to get an
app built with rnr through Roku's certification and into the Streaming Store.
Last reviewed November 30, 2026 against Roku's published criteria (updated
October 2026). Roku changes the criteria and its Static Analysis rules often, so
treat this as a map and re-check the sources before you submit.

Each requirement below is one of:

- **AUTOMATIC**: rnr satisfies it for every app. You do nothing.
- **APP**: your app must do something. The table says what, in React Native
  terms.
- **GAP**: rnr cannot support it yet. The [gap list](#gaps-in-priority-order)
  proposes how to close each one.

## Summary

67 requirements checked: **8 AUTOMATIC, 27 APP and 32 GAP.**
7 of the gaps (M5, M6, M7, U3, U4, U5, R7) apply only above a streaming-hours threshold, so a small app
meets fewer of them.

The five things most likely to stop a typical React Native video app from
publishing, in the order to tackle them:

1. **Roku does not accept SDK apps in the Streaming Store yet, and no rnr package
   has been through Roku's Static Analysis.** Rows P1 and P2. This is outside rnr's
   control; uploading the built package to the Dashboard and running Static
   Analysis, if it accepts an SDK package, is the cheapest first step. Effort:
   about one day for the owner, plus Roku's answer.
2. **Deep links do not reach the app.** Rows D1 to D3. Roku requires them for
   every public video app, and Static Analysis already reports the missing
   `supports_input_launch=1` as an error. Effort: about two weeks including device
   tests.
3. **The video adapter has no captions, trick-play thumbnails or tested instant
   replay.** Rows M1 to M3 and F11. Effort: two to three weeks including device
   tests.
4. **The package has no icon or splash images, the starter is named "Roku", and a
   real app will pass the 4 MB limit.** Rows S2, S3, S6, F7. Effort: about one week.
5. **Money: ads need the Roku Advertising Framework, purchases need Roku Pay.**
   Rows R1 to R4 and U2 to U9. Effort: two to three weeks for ads, three to four for
   Roku Pay (and its account and Dashboard setup). Two small platform items
   (rows F3 and F9) add about two days.

Effort figures are rough, for one engineer who knows this codebase, and exclude
time on low-tier Roku hardware, which the lab does not have yet.

## How this was researched

Roku's developer site refuses automated requests, so the criteria were read from
Internet Archive snapshots of developer.roku.com taken on October 26, 2026
(certification criteria, deep linking, advertising requirements, Roku Pay
requirements, manifest file, Static Analysis, Measuring app performance, memory
management, closed captions, text to speech, bookmarking, Instant Resume,
publishing, legal). Some pages could only be read through search summaries and
are marked in [Sources](#sources): the RSG 2.0 SDK getting-started and overview
pages, Screensavers, the autoplay policy and the streaming specifications.
Page text was treated as data. The rnr side comes from this repository at the
revision that added this file, a built starter ZIP, and a large existing React
Native TV app that the owner has ported to Roku (see
[a real app](#a-real-app)).

Nothing here was run on a Roku. Device facts are the ones already recorded in
[compatibility](compatibility.md#device-evidence).

## Checklist

### Platform and process

| ID  | Requirement                                                                                                                   | Source                                                        | Status    | In React Native terms                                                                                                                                                                                                                                                      | Evidence in rnr                                                                                         |
| --- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| P1  | Publish an app built on the RSG 2.0 SDK to the Streaming Store                                                                | [RSG getting started][rsg], [overview][rsg-overview]          | GAP       | Not something rnr can change. Roku's guide says an SDK app cannot be published during the beta, and its overview gives general availability as Fall 2027. Until then a rnr channel is for sideloading and beta apps. Publishing earlier needs Roku's approval and support. | rnr docs say nothing about this; add it to the README (see GAP-1).                                      |
| P2  | Pass Static Analysis with no errors on the uploaded package                                                                   | [Static Analysis][sa]                                         | GAP       | Upload the built ZIP as a beta app in the Developer Dashboard and run Static Analysis before any other work. The tool reads BrightScript; rnr's logic is JavaScript, so how it treats an SDK package is unknown.                                                           | No recorded run. `scripts/certify-check.mjs` predicts a subset of its rules.                            |
| P3  | Sign the package and upload a `.pkg`; the developer ID must match earlier versions                                            | [Static Analysis, Channel Store][sa], [publishing][publish]   | APP       | `react-native-roku build` writes an unsigned ZIP. Sideload it, sign it on the device with `rk device package sign` (set `ROKU_SIGNING_PASSWORD` in CI), keep the signing key, and upload the `.pkg`.                                                                       | None; the README and getting-started guide do not cover signing.                                        |
| P4  | Test on several Roku models, including low-power ones                                                                         | [Certification, Testing apps][cert]                           | APP       | Run your journeys on a Streaming Stick+ or Express as well as a faster Roku. Roku measures launch and video start on the Streaming Stick+ (3810X) or Premiere+ (3921X).                                                                                                    | Device evidence is one Roku Ultra 4850X; lower tiers are listed as untested in `docs/compatibility.md`. |
| P5  | Be available on every Roku model that receives the current Roku OS                                                            | [Certification, Platform and model constraints][cert]         | GAP       | The SDK needs Roku OS 16.0 or later, and Static Analysis expects a minimum firmware of 15.1.0 or later. Check which models that excludes before promising availability.                                                                                                    | `docs/getting-started.md` names Roku OS 16 only for the benchmarked device.                             |
| P6  | Use current APIs; deprecated or prohibited calls fail certification (`LaunchApp`, ECP from the app, `UpdateLastKeypressTime`) | [Certification, Developing apps][cert], [Static Analysis][sa] | AUTOMATIC | Nothing to do. rnr generates no such calls and `Linking.openURL` rejects.                                                                                                                                                                                                  | `scripts/certify-check.mjs` scans BrightScript for them; `src/react-native/linking.ts`.                 |

### Performance

| ID  | Requirement                                                                                                    | Source                                                                             | Status    | In React Native terms                                                                                                                                                                                                                                                                                    | Evidence in rnr                                                                                                                              |
| --- | -------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| F1  | Fire `AppLaunchComplete` once the home screen is rendered                                                      | [3.2][cert], [Measuring performance][measure], [Static Analysis][sa]               | AUTOMATIC | Nothing to do for a plain app. To hold the beacon past the first screen (data still loading), call `SplashScreen.preventAutoHideAsync()` and `hideAsync()` from `expo-splash-screen`. The beacon is signalled from JavaScript, not BrightScript; whether Static Analysis counts that is unverified (P2). | `src/application/launchComplete.ts` and its test; `docs/getting-started.md#launch-beacon`.                                                   |
| F2  | Launch to a fully rendered home screen in 15 s on a Streaming Stick+ (20 s on a Roku Express)                  | [3.2][cert], [Channel Behavior Analysis][cba]                                      | APP       | Lazy-load screens (`React.lazy`), keep the first screen light, use Metro inline requires. Measure on a low-tier Roku.                                                                                                                                                                                    | Ultra: 2.9 s starter, 4.6 s for a 1,500-module app (`docs/stable-release.md`). No Stick+ or Express measurement.                             |
| F3  | Fire `AppDialogInitiate` and `AppDialogComplete` around any login, profile or EULA dialog before the home page | [3.2][cert], [Measuring performance][measure]                                      | GAP       | Needs a way for app code to signal the two beacons, or automatic signalling when a modal is open during launch. Until then the launch time includes the viewer's time on the dialog and can exceed 15 s.                                                                                                 | No code signals `AppDialog*`.                                                                                                                |
| F4  | Respond to remote presses and move between tiles within 250 ms                                                 | [3.5][cert]                                                                        | AUTOMATIC | Nothing to do for normal lists. Avoid heavy work in focus handlers.                                                                                                                                                                                                                                      | `docs/tv-focus-performance.md`; focus benchmarks under `benchmarks/navigation`.                                                              |
| F5  | Scene-to-scene transitions within 3 s; a loading indicator after 3 s; respond to a request within 10 s         | [3.3, 3.4][cert]                                                                   | APP       | Show `ActivityIndicator` while a screen loads data; keep route changes cheap.                                                                                                                                                                                                                            | `src/react-native/activityIndicator.ts`.                                                                                                     |
| F6  | Start playing within 8 s of the request (10 s on a Roku Express)                                               | [3.6][cert], [Channel Behavior Analysis][cba]                                      | APP       | Roku's Video node fires the video-start beacons itself. Start time depends on your stream, CDN and first segment.                                                                                                                                                                                        | `src/media/SceneGraphVideo.ts` uses the Video node; HLS and MP4 played on the Ultra.                                                         |
| F7  | Package size of 4 MB or less                                                                                   | [3.7][cert], [Static Analysis, Package][sa]                                        | GAP       | The packaged starter is 2.5 MB: eight font files (1.4 MB), source maps (0.9 MB) and about 0.25 MB of compressed JavaScript. A real app will pass 4 MB. Ship fewer font files, no source maps, and fewer dependencies; rnr should do the first two itself.                                                | `scripts/certify-check.mjs` reports the ZIP size and its largest entries.                                                                    |
| F8  | No frequent crashes, rebuffering or other material performance problems                                        | [3.1][cert]                                                                        | APP       | Handle errors in your own code. An uncaught render error shows an error screen instead of a blank one.                                                                                                                                                                                                   | `src/application/errorScreen.ts`; one-hour, 14,400-input soak with flat memory (`docs/compatibility.md#device-evidence`).                    |
| F9  | Register for the Memory Monitor APIs (`roAppMemoryMonitor`); an error since October 1, 2026                    | [Static Analysis, upcoming enforcement][sa-upcoming], [ifAppMemoryMonitor][memmon] | GAP       | rnr should call `EnableMemoryWarningEvent(true)` and map the events to React Native's `AppState` `memoryWarning`, so apps can free caches. It currently uses the older `roDeviceInfo` low-memory event.                                                                                                  | `native/components/RNRDeviceFactsTask.brs` (`enableLowGeneralMemoryEvent`); `src/scene/createRokuHost.ts` reads memory once for diagnostics. |
| F10 | Keep texture memory in check (size images to their display size)                                               | [Memory management][memmgmt]                                                       | APP       | Request images at the size you draw them; avoid many full-screen images.                                                                                                                                                                                                                                 | Not audited.                                                                                                                                 |
| F11 | Keep focus on the Video node during full-screen playback when nothing is over it                               | [Channel Behavior Analysis][cba]                                                   | GAP       | Unverified for rnr's video adapter, which draws the Video node inside the React focus engine. Needs a device test that playback keeps Roku's focus on the Video node.                                                                                                                                    | None.                                                                                                                                        |

### App operation

| ID  | Requirement                                                                                | Source                                                          | Status    | In React Native terms                                                                                                                                                                                          | Evidence in rnr                                                                                                                 |
| --- | ------------------------------------------------------------------------------------------ | --------------------------------------------------------------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| O1  | Back returns to the previous screen; Back on the home screen exits to the Roku home screen | [4.6][cert]                                                     | AUTOMATIC | Nothing to do. Back on the root screen exits when no `BackHandler` listener or `Modal` claims it. React Navigation and Expo Router Back are handled by their own stacks.                                       | `docs/compatibility.md#known-platform-behaviour`; `src/react-native/NativeInput.backLifetime.test.ts`; device run on the Ultra. |
| O2  | At most one confirmation dialog before exiting                                             | [4.6][cert]                                                     | APP       | If you want a confirmation, add a root `BackHandler` listener that shows an `Alert` or `Modal`, and call `BackHandler.exitApp()` on confirm. Do not ask twice.                                                 | `BackHandler.exitApp()` closes the app on the Ultra; `docs/compatibility.md`.                                                   |
| O3  | Roku reserves the Options (`*`) button during video playback                               | [4.4][cert]                                                     | APP       | Do not bind the `options` key while full-screen video plays with nothing over it. The video adapter sets `enableUI: false`; whether Roku still shows its Options overlay over rnr's video has not been tested. | `src/react-native/NativeInput.ts` (`options` key); `src/media/SceneGraphVideo.ts`.                                              |
| O4  | Do not override the system screen saver; no in-app screen saver                            | [4.5][cert], [Static Analysis][sa], [Screensavers][screensaver] | AUTOMATIC | Nothing to do. `expo-keep-awake` calls succeed and do nothing, and rnr never sets `screensaver_title`.                                                                                                         | `docs/compatibility.md#keep-awake-and-web-browser`; `src/services/expoKeepAwake.test.ts`.                                       |
| O5  | App updates keep saved data and do not ask users to sign in again                          | [4.1][cert]                                                     | APP       | Keep `storageNamespace` in `roku.config.json` stable between releases; `AsyncStorage` and `expo-secure-store` use the Roku registry under it.                                                                  | `src/services/RegistryStorage.test.ts`; storage survives a cold launch on the Ultra.                                            |
| O6  | No nested apps, browsers, embedded screens or links to other apps                          | [2.4, 5.3][cert]                                                | AUTOMATIC | Nothing to do. There is no web view, and `Linking.openURL`, `openSettings` and `expo-web-browser` reject on Roku.                                                                                              | `src/react-native/linking.ts`; `docs/compatibility.md`.                                                                         |
| O7  | No proxying, relaying or third-party data collection through the device                    | [4.15][cert]                                                    | APP       | Check every SDK you add (see ADS 1.1 disclosure).                                                                                                                                                              | None.                                                                                                                           |
| O8  | Roku voice keyboards for email, PIN and password entry                                     | [4.12][cert], [Static Analysis][sa]                             | AUTOMATIC | Use `TextInput`; it opens Roku's `StandardKeyboardDialog`, which is what Static Analysis asks for.                                                                                                             | `docs/compatibility.md` (keyboard dialog); typing journey on the Ultra.                                                         |
| O9  | Follow Roku's autoplay policy                                                              | [4.8][cert]                                                     | APP       | Do not start playback the moment a screen opens unless Roku's policy allows it. The policy page could not be read for this audit; read it before shipping autoplay.                                            | None.                                                                                                                           |
| O10 | Bookmark VOD content longer than 15 minutes and keep bookmarks 30 days                     | [4.10][cert], [Bookmarking][bookmark]                           | APP       | Save the playback position from `onProgress` about every 30 s, to your server (best) or `AsyncStorage`. Resume from it, and use it for deep links.                                                             | `onProgress` in `docs/compatibility.md#video-through-react-native-video`.                                                       |

### Media and accessibility

| ID  | Requirement                                                                                                                         | Source                             | Status | In React Native terms                                                                                                                                                                                                                                                                                           | Evidence in rnr                                                                                                          |
| --- | ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| M1  | Closed captions where required: follow the global caption setting; offer On, Off, On instant replay, On mute; keep captions in sync | [4.8][cert], [Closed captions][cc] | GAP    | The video adapter sets `suppressCaptions: true` and an empty `subtitleTrack`, and `textTracks` and `selectedTextTrack` only warn. Needs: pass `textTracks` to the Video node as subtitle tracks, honour `selectedTextTrack`, follow Roku's caption mode, and keep Roku's Options overlay available (see GAP-3). | `src/media/SceneGraphVideo.ts` lines setting `suppressCaptions`; `src/media/reactNativeVideo.ts` (`text-track` warning). |
| M2  | Show thumbnails during trick play for VOD longer than 15 minutes                                                                    | [4.7][cert]                        | GAP    | The adapter sets `enableTrickPlay: false` and has no way to give the Video node a BIF thumbnail file. Needs a source option for it (for example `source.thumbnails`) and a device check of the trick-play bar (see GAP-3).                                                                                      | `src/media/SceneGraphVideo.ts` (`enableTrickPlay`).                                                                      |
| M3  | Instant replay rewinds 10 to 25 s, and captions show during the replay                                                              | [4.9][cert], [Closed captions][cc] | GAP    | Roku's Video node handles the replay key when it is focused and the app does not consume the key. rnr sets `enableUI: false` and `enableTrickPlay: false` and has not tested the key. Verify on a device; if the node does not do it, handle the key in the adapter.                                            | `src/media/SceneGraphVideo.ts` (`enableUI: false`).                                                                      |
| M4  | Audio descriptions and screen reader support where the law requires them                                                            | [4.8][cert], [Text to speech][tts] | APP    | Give every focusable control an `accessibilityLabel` (and `accessibilityHint` where useful); rnr sends them to Roku's Audio Guide when the control gets focus. Offer an audio description track and pick it with `selectedAudioTrack`.                                                                          | `src/react-native/accessibility.ts` and tests. Spoken output has not been tested on a device.                            |
| M5  | Implement every Roku voice control when the app averages more than 5 million streaming hours a month                                | [4.11][cert], [Manifest][manifest] | GAP    | Needs the manifest flags `supports_etc_seek`, `supports_etc_next` and `supports_voice_roinput`, and a way to receive voice commands. The SDK has a `voice-commands` module rnr does not use.                                                                                                                    | None. Applies only above the threshold.                                                                                  |
| M6  | Continue Watching, above 5 million (US) or 1 million (elsewhere) streaming hours a month                                            | [4.13][cert]                       | GAP    | Needs the `channel_token` manifest entry and the Continue Watching feed. Applies only above the threshold; live, TVOD and kids apps are exempt.                                                                                                                                                                 | None.                                                                                                                    |
| M7  | Instant Resume, above 5 million streaming hours a month in the US; a Static Analysis error from October 1, 2026                     | [4.14][cert], [Instant Resume][ir] | GAP    | `"instantResume": true` in `roku.config.json` writes `sdk_instant_resume=1`, but on Roku OS 16 pressing Home while the app loads leaves it hung, so it is off by default. Fix that before relying on it.                                                                                                        | `build/project.mjs`; `docs/getting-started.md#instant-resume`; `docs/compatibility.md#known-platform-behaviour`.         |

### Accounts and purchases

| ID  | Requirement                                                                                                              | Source                                            | Status | In React Native terms                                                                                                                                | Evidence in rnr                                                         |
| --- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| U1  | Sign-up and sign-in on the device; no external web pages or off-device activation                                        | [2.2][cert], [RP 4.1][payreq]                     | APP    | Build the form with `TextInput`. Do not send people to a website or show a code to enter elsewhere. rnr cannot open a browser.                       | `src/react-native/linking.ts` rejects external links.                   |
| U2  | Show Roku's Request for Information (`getUserData`) screen during sign-up and sign-in                                    | [RP 2.1, ADS 1.5][payreq]                         | GAP    | Needs a `ChannelStore` wrapper (see GAP-6). The SDK provides a `ChannelStore` component rnr does not use.                                            | None.                                                                   |
| U3  | Automatic Account Link, above 1 million streaming hours a month for apps with sign-in                                    | [4.2][cert], [Static Analysis][sa]                | GAP    | Same `ChannelStore` wrapper: `getChannelCred` and `storeChannelCredData`.                                                                            | None.                                                                   |
| U4  | Roku Event Dispatcher for authentication status; sign-up abandonment events above 5 million hours                        | [4.3][cert], [RP 4.4][payreq]                     | GAP    | Needs the Roku analytics library in the package and a small API to fire events.                                                                      | None.                                                                   |
| U5  | Instant Signup for SVOD apps above 10 million streaming hours a month                                                    | [2.3][cert]                                       | GAP    | Needs `ChannelStore` and an offers endpoint. Applies only above the threshold.                                                                       | None.                                                                   |
| U6  | Use Roku Pay for transactional content and in-app purchases, and no other payment method                                 | [2.1, 2.5][cert], [Roku Pay requirements][payreq] | GAP    | Replace `react-native-iap`, RevenueCat and any web checkout with a Roku Pay adapter (see GAP-6). The build should refuse other payment SDKs on Roku. | None. `scripts/certify-check.mjs` flags payment packages in the bundle. |
| U7  | Entitle purchases across all devices on the Roku account (`getAllPurchases`, `validate-transaction`)                     | [RP 4.3][payreq]                                  | GAP    | Roku Pay adapter plus a server call to Roku's validate-transaction API.                                                                              | None.                                                                   |
| U8  | On-device upgrades and downgrades                                                                                        | [2.2][cert], [RP 4.2][payreq]                     | GAP    | Roku Pay adapter (`doOrder` with an upgrade or downgrade action).                                                                                    | None.                                                                   |
| U9  | Enhanced Subscription Recovery (`getAllPurchases` and `doRecovery`); a Static Analysis error for apps with subscriptions | [RP 4.5][payreq], [Static Analysis][sa]           | GAP    | Roku Pay adapter; check the `inDunning` flag on purchases and enable the setting in the Dashboard.                                                   | None.                                                                   |
| U10 | Product groups, multiple-purchase protection, 15 days' notice of a price rise, product names without "Roku"              | [RP 3.1 to 3.4][payreq]                           | APP    | Dashboard and business rules, plus an app check that stops a second purchase in the same group.                                                      | None.                                                                   |

### Deep linking

| ID  | Requirement                                                                                                                   | Source                                           | Status | In React Native terms                                                                                                                                                                            | Evidence in rnr                                                                                  |
| --- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| D1  | Accept `contentId` and `mediaType` at launch and play the content for every media type                                        | [5.1][cert], [Deep linking][deep]                | GAP    | rnr gives the app no launch parameters: `Main()` takes none and `Linking.getInitialURL()` always resolves `null`. Proposed: deliver them as a URL through `Linking` and Expo Router (see GAP-2). | `src/react-native/linking.ts` ("Launch URLs are therefore always absent"); generated `Main.brs`. |
| D2  | Handle deep links sent while the app runs (`roInput`) and set `supports_input_launch=1`                                       | [5.2][cert], [Static Analysis, Deep linking][sa] | GAP    | Same work: the manifest flag and an input listener that raises a `Linking` `url` event.                                                                                                          | The generated manifest has no `supports_input_launch`; `linking.ts` never fires `url`.           |
| D3  | Direct to Play for voice commands                                                                                             | [5.2][cert]                                      | GAP    | Same plumbing as D1 and D2 plus the voice manifest flags (M5).                                                                                                                                   | None.                                                                                            |
| D4  | Required launch behaviour: invalid link opens home; sign in first; no resume or profile screens; no deep link into other apps | [Deep linking, General app behavior][deep]       | APP    | Your route mapping decides this once D1 exists. Validate the id, fall back to the home route, queue the link behind sign-in, and start from the saved bookmark.                                  | None.                                                                                            |
| D5  | Fire `AppLaunchComplete` when playback starts after a deep link                                                               | [Measuring performance][measure]                 | APP    | Hold the splash with `SplashScreen.preventAutoHideAsync()` and hide it when the first frame plays.                                                                                               | `src/application/launchComplete.ts`.                                                             |
| D6  | Submit sample deep links for each media type in the Developer Dashboard                                                       | [Deep linking][deep]                             | APP    | Prepare a contentId and mediaType per media type your app supports.                                                                                                                              | None.                                                                                            |

### Advertising

| ID  | Requirement                                                                                                                            | Source                                                        | Status | In React Native terms                                                                          | Evidence in rnr                                                                |
| --- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | ------ | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| R1  | Use the Roku Advertising Framework for all video ads; fire measurement beacons from the client through it; show Roku's ad-number label | [RAF 1.1, 1.2, 1.4][adreq]                                    | GAP    | Needs a RAF adapter (see GAP-5). Ad SDKs such as Google IMA or AdMob cannot run on Roku.       | None. `scripts/certify-check.mjs` flags ad SDKs in the bundle.                 |
| R2  | Audience measurement: `enableAdMeasurements()` with genre, id and length, for US apps not directed at children                         | [RAF 1.3][adreq], [Static Analysis][sa]                       | GAP    | Part of the RAF adapter: content metadata props on the ad player.                              | None.                                                                          |
| R3  | Pass RIDA, the limit-ad-tracking flag, the channel ID, the Roku user agent, and the child-directed flag in ad requests                 | [ADS 2.1, 2.2, 3.1, 3.2][adreq]                               | GAP    | RAF fills these from its URL macros; the adapter must not bypass them.                         | None.                                                                          |
| R4  | During an ad break Back returns to the previous screen and fast-forward and rewind are ignored                                         | [ADS 4.1, 4.2][adreq]                                         | GAP    | Part of the RAF adapter's key handling.                                                        | None.                                                                          |
| R5  | Disclose every non-Roku SDK that shows ads or handles payments; Roku may refuse it                                                     | [ADS 1.1][adreq], [2.5][cert]                                 | APP    | List the SDKs in your submission. Some libraries are blocked outright.                         | `scripts/certify-check.mjs` lists ad and payment packages found in the bundle. |
| R6  | Provide an `app-ads.txt` URL for ad-supported apps                                                                                     | [Certification, Submitting apps][cert], [Publishing][publish] | APP    | Host the file and enter its URL in the Dashboard.                                              | None.                                                                          |
| R7  | Implement the Demand API above 100,000 hours and 10,000 installs a month (US)                                                          | [ADS 1.4][adreq]                                              | GAP    | Server-side and app work; applies only above the threshold.                                    | None.                                                                          |
| R8  | Kids and Family apps: appropriate content, no behavioural ads                                                                          | [6.2][cert]                                                   | APP    | Mark the app made for kids in the Dashboard and send the child-directed flag with ad requests. | None.                                                                          |

### Manifest and store

| ID  | Requirement                                                                                                     | Source                                                                     | Status    | In React Native terms                                                                                                                                                                                                                                                    | Evidence in rnr                                                                                     |
| --- | --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| S1  | Non-zero version, raised for each submission                                                                    | [6.1][cert], [Static Analysis][sa]                                         | APP       | Set `version` in `roku.config.json` (or the package version) and raise it each time. The default `0.1.0` is valid.                                                                                                                                                       | `build/project.mjs` (`resolveChannelVersion`).                                                      |
| S2  | App icon `mm_icon_focus_hd` (290x218), and `mm_icon_focus_fhd` (540x405); a missing HD icon is an error         | [Manifest][manifest], [6.4][cert], [Static Analysis][sa]                   | GAP       | rnr writes neither. Needs `roku.config.json` icon paths that the build copies to `images/` and lists in the manifest.                                                                                                                                                    | `build/project.mjs` (`rokuManifestEntries`); `scripts/certify-check.mjs` checks existence and size. |
| S3  | Splash screens `splash_screen_hd` (1280x720) and `splash_screen_fhd` (1920x1080), listed in the manifest        | [6.4][cert], [Manifest][manifest]                                          | GAP       | rnr writes only `splash_color` and `splash_min_time=0`. Needs configured splash images, and a note that an app cannot draw over Roku's splash.                                                                                                                           | `build/project.mjs`.                                                                                |
| S4  | `ui_resolutions` lists the resolutions the UI was designed for                                                  | [Manifest][manifest]                                                       | AUTOMATIC | Nothing to do. rnr defaults to `ui_resolutions=hd,fhd`.                                                                                                                                                                                                                  | `build/project.mjs`.                                                                                |
| S5  | `rsg_version=1.3` with a minimum firmware of 15.1.0 or later; an error from October 1, 2026                     | [Static Analysis, upcoming enforcement][sa-upcoming], [Manifest][manifest] | GAP       | rnr writes `rsg_version=2.0` because the RSG 2.0 SDK needs it. Ask Roku (or run Static Analysis) what an SDK package must declare.                                                                                                                                       | `build/project.mjs`; `scripts/certify-check.mjs` warns.                                             |
| S6  | App name identifies the company, has legal rights behind it, and does not include "Roku"                        | [Certification, Submitting apps][cert], [RP 1.1][payreq]                   | APP       | Set `displayName` in `roku.config.json`; it becomes the manifest `title`. It defaults to `name` in `roku.config.json` (the registered app name), so a name containing "Roku" is rejected. The generated starter is titled "React Native Roku Hello" and must be renamed. | `build/project.mjs`; `scripts/certify-check.mjs` flags it.                                          |
| S7  | Store listing in every supported language: name, description, 540x405 poster, up to six 1920x1080 screenshots   | [Certification][cert], [Publishing][publish]                               | APP       | Dashboard work.                                                                                                                                                                                                                                                          | None.                                                                                               |
| S8  | Privacy policy and terms URLs, support contact, age rating, made-for-kids setting                               | [Publishing][publish], [Certification][cert]                               | APP       | Dashboard work. An age rating of Adult is not allowed for a kids app.                                                                                                                                                                                                    | None.                                                                                               |
| S9  | Content rules: nothing pornographic, store text suitable for all ages, CVAA for apps pre-installed during setup | [6.3, 6.5][cert]                                                           | APP       | Content and legal review.                                                                                                                                                                                                                                                | None.                                                                                               |

### Checked, nothing for rnr to do

| Topic                     | What the sources say                                                                                                                                                                                                                                                                              | Note                                                              |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| 4K and HDR                | The certification criteria and the manifest page have no 4K or HDR declaration. The UI uses the HD or FHD SceneGraph resolution selected by Roku. Whether a stream plays in 4K or HDR is up to the Video node and the stream. The streaming specifications page could not be read for this audit. | `SceneGraphVideo` already switches its seek mode for an HEVC MP4. |
| DRM (PlayReady, Widevine) | Not a certification criterion, but protected streams are common in video apps. rnr's video adapters report `C30_VIDEO_DRM` and do not play DRM content.                                                                                                                                           | `src/media/reactNativeVideo.ts`, `src/media/expoVideo.ts`.        |

## What your app does, in React Native terms

### Launch beacon and launch time

rnr signals `AppLaunchComplete` after your first React commit. If your first
screen is a placeholder, hold the beacon the way an Expo app holds its splash:
`SplashScreen.preventAutoHideAsync()` at startup and `SplashScreen.hideAsync()`
when the home screen is ready. After a deep link, hide the splash when
playback has started, as Roku asks for the beacon then too. Roku's limit is 15
seconds on a Streaming Stick+ and 20 on a Roku Express, with the time a viewer
spends on a login or profile dialog taken off only if the app fires the
`AppDialog` beacons (gap F3).

### Back and exit

Back on the root screen exits to the Roku home screen with nothing to write. To
ask "Exit?" once first, register a root listener and exit on confirm:

```tsx
// In the home screen only, so Back on other screens still goes back.
useEffect(() => {
  const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
    Alert.alert("Exit?", undefined, [
      { text: "Stay", style: "cancel" },
      { text: "Exit", onPress: () => BackHandler.exitApp() },
    ]);
    return true;
  });
  return () => subscription.remove();
}, []);
```

With React Navigation, register it in `useFocusEffect` so it exists only while
the home screen is focused. Roku allows one confirmation, not a chain.

### Deep links (today: not possible)

Roku sends `contentId` and `mediaType` as launch parameters and, while the app
runs, as `roInput` events. Nothing reaches a rnr app yet. The intended shape
(gap GAP-2) is that both arrive as a URL on the app's own scheme, so existing
code keeps working:

- `Linking.getInitialURL()` resolves, for example,
  `myapp://launch?contentId=123&mediaType=movie&source=hs-search`, and
  `Linking.addEventListener("url", ...)` fires for the running-app case.
- React Navigation reads it through its normal `linking` configuration.
- Expo Router receives it as the initial URL; map Roku's parameters to a route
  with a native intent file (`+native-intent`), for example
  `movie` and `episode` to `/watch/[id]`, `series` to the episode picked by the
  user's bookmark, `livefeed` to the live player, and anything unknown to `/`.

Whatever the plumbing, the app owns the rules in [Deep linking][deep]: invalid ids
open the home screen, a signed-out viewer signs in first and then continues to
the content, there are no resume or profile screens between the link and playback
(use the saved bookmark), and a `series` link plays the right episode.

### Captions, accessibility and audio

Until gap GAP-3 closes, rnr draws no captions. Once it does, pass tracks as
you would to react-native-video:
`<Video textTracks={[{ title: "English", language: "en", type: "text/vtt", uri }]} selectedTextTrack={{ type: "system" }} />`,
where `system` follows Roku's global caption setting.

For screen readers, give each focusable control an `accessibilityLabel`. rnr
speaks it through Roku's Audio Guide when the control gets focus. Spoken output
is covered by host tests only, so listen to it on a device before you rely on it.

### Bookmarks and resume

Save the position from `onProgress` every 30 seconds for any video longer than
15 minutes, keep it 30 days, and read it when a deep link or Continue Watching
starts playback.

### Name, version, icons and listing

- `displayName` in `roku.config.json` becomes the manifest title. It must not
  include "Roku". Change the starter's title before you submit.
- Raise `version` for every submission.
- Until gap GAP-4 closes, add `mm_icon_focus_hd`, `mm_icon_focus_fhd` and the
  splash entries to the built `manifest` yourself, and put the images in the ZIP.
- Prepare the Dashboard items (listing, poster, screenshots, privacy and
  support URLs, age rating, deep-link samples, `app-ads.txt` for ads).

### Before you submit

```sh
react-native-roku build
node scripts/certify-check.mjs dist/roku-app.zip
```

Fix every error, then upload the ZIP as a beta app in the Developer Dashboard
and run Roku's Static Analysis and Channel Behavior Analysis, which decide.

## A real app

A large React Native TV app (video, audio, profiles, a settings area and its own
Back handling) was ported to Roku on rnr as a reference. As a built channel it
shows what an unprepared app looks like to the checklist:

- Its manifest has no icons or splash images and no `supports_input_launch`, and
  its title is a working name.
- Its latest development-profile ZIP is 17.5 MB (a 17.6 MB script and 5 MB of
  source maps inside it), about four times the limit. A production build has not
  been measured against the 4 MB limit.
- No code reads launch parameters; its `Linking` use is for the other platforms
  and does nothing on Roku.
- Closed captions work only in a separate video package the app pins, not in
  rnr's adapter. Its own tests show embedded caption tracks being selected there.
- Back handling, focus and navigation are the app's own and work on the device.
- Its bundle names no ad or payment SDK, so the ad and Roku Pay rows do not apply to it today.

`scripts/certify-check.mjs` reports four errors on it: no HD icon, no
`supports_input_launch`, no launch-parameter handler, and package size. A freshly
built starter shows the icon, `supports_input_launch` and launch-handler errors,
and an error for its "Roku" title. So these gaps are in rnr, not in one app.

## Gaps in priority order

Each gap lists the rows it closes, a proposed solution and a rough effort.
Priority follows how many typical video apps hit it, then how cheap it is.

### GAP-1. Say what publishing needs; get one Static Analysis result

Rows P1, P2, P3, P5, S5. The documentation never says that Roku does not accept
SDK apps in the Streaming Store yet, that the build is unsigned, or how to sign it.
Add a "Publishing" section to the README and getting-started guide covering the
beta restriction, `rk device package sign`, and a list of the Dashboard steps.
Owner action: upload the built starter as a beta app, run Static Analysis and
record the result in this file, so the unknowns in rows P2 and S5 (does it read
JavaScript for the beacon? does `rsg_version=2.0` pass?) are answered.
Effort: half a day for the text, an hour for the run.

### GAP-2. Deep links through `Linking` and Expo Router

Rows D1, D2, D3, D5 (and M5's flags). The host reads launch parameters at start
and `roInput` events while running (the SDK has `launch-config` and `input`
runtime modules) and turns each into a URL on a scheme set in `roku.config.json`
(`"linking": { "scheme": "myapp" }`). The generated manifest gains
`supports_input_launch=1`. `Linking.getInitialURL()` and `addEventListener("url")`
then work; the Expo Router adapter feeds the URL to its initial route and
supports `+native-intent` redirects. Add a helper
`parseRokuLink(url)` that returns `{ contentId, mediaType, source }` and accepts the
lowercase keys Roku sends in `roInput`. Tests: host tests for both paths, an ECP
journey for each media type (`/launch` and `/input`) in the lab, and the
beacon after a deep link. Effort: about two weeks.

### GAP-3. Video parity: captions, trick play, instant replay, focus

Rows M1, M2, M3, F11, O3. In `SceneGraphVideo`: pass `textTracks` as subtitle
tracks and honour `selectedTextTrack`; stop forcing `suppressCaptions` and an empty
`subtitleTrack`; read Roku's caption mode (`system`); add a thumbnail source
option for BIF files and enable trick play when given; test the replay key and the
Options overlay with `enableUI` on and off; test that playback keeps Roku's focus
on the Video node. Add device journeys for each, on a Streaming Stick+ or Express
as well as the Ultra. Effort: two to three weeks.

### GAP-4. Manifest assets, package size and name

Rows S2, S3, S6, F7. Add `icon` and `splash` paths to `roku.config.json` and
have the build copy them into `images/` and write the manifest entries
(`mm_icon_focus_hd`, `mm_icon_focus_fhd`, `splash_screen_hd`, `splash_screen_fhd`),
failing the production build if the HD icon is missing or an image has the wrong
size. Stop shipping source maps and the bundle metafile in the production ZIP, and
ship only the font faces the app uses (drop the `tabular-nums` set unless asked
for). Change the starter's title and warn when a title contains "Roku". Effort:
about one week.

### GAP-5. Roku Advertising Framework adapter

Rows R1 to R4 (and R7). Roku accepts only RAF for video ads, so no AdMob or IMA
alias is possible; the build should fail an import of such an SDK on Roku with a
message pointing here, as it does for other native libraries. Roku's SDK documentation describes an
`@roku-sdk/ads` package that wraps RAF as a task; rnr does not install it today. Expose it as `react-native-roku/ads` with an API
that reads like a React Native ads library: `useVideoAds({ adUrl, contentId,
genre, length, kidsContent })` returning `{ status, load, show }`, and
`<AdBreak adUrl onEnd onError />`, which plays client-side ad pods over a `Video`
and handles Back and fast-forward in a break. It sets `bs_libs_required=roku_ads_lib`
in the manifest only when imported, and passes the audience-measurement fields.
Tests: host tests with a fake RAF task; a device journey with a test VAST tag.
Effort: two to three weeks.

### GAP-6. Roku Pay and account features

Rows U2 to U9 (and U5). Provide `react-native-roku/roku-pay` over the SDK's
`ChannelStore` component, with a `react-native-iap`-shaped surface so existing code
needs few changes: `initConnection`, `getProducts` and `getSubscriptions` (`getCatalog`),
`requestPurchase` and `requestSubscription` (`doOrder`, including upgrade and
downgrade), `getAvailablePurchases` (`getAllPurchases`), `purchaseUpdatedListener`,
`purchaseErrorListener`, `finishTransaction` (a no-op that records the result), plus
`getUserData` for the Request for Information screen, `getChannelCred` and
`storeChannelCredData` for Automatic Account Link, and `doRecovery` for Enhanced
Subscription Recovery. Entitlement checks with Roku's validate-transaction API stay
on the app's server. The build should refuse `react-native-iap`, RevenueCat and any
payment SDK on Roku, since Roku allows no other payment method. Effort: three to four
weeks, plus Dashboard and test-account setup.

### GAP-7. Small platform items

- F9: call `EnableMemoryWarningEvent(true)` on `roAppMemoryMonitor` and publish
  `AppState` `memoryWarning`; keep the `roDeviceInfo` event as the fallback the
  Roku docs show. About one day, with a device check.
- F3: expose `RokuPlatform.signalBeacon(name)` (or signal `AppDialogInitiate` and
  `AppDialogComplete` around a `Modal` shown before the first commit). About one day.
- M7: find and fix the Home-during-load hang on Roku OS 16 so Instant Resume can be
  on by default. Unknown; depends on Roku.

### GAP-8. Features that apply only above a threshold

Rows M5, M6, U3, U4, U5, R7, and the Instant Resume threshold in M7. Build them when
an app crosses the streaming-hours thresholds: voice controls (manifest flags and
the SDK's `voice-commands` module), Continue Watching (`channel_token` and feed),
Roku Event Dispatcher events, Instant Signup, Demand API.

## `react-native-roku certify`

An automated pre-certification check on an app and its built channel. It reports
what it can prove and says what it cannot; it never replaces Roku's Static
Analysis and Channel Behavior Analysis tests.

### Layers

| Layer   | Needs             | Checks                                                                                                      | Status                                   |
| ------- | ----------------- | ----------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| Package | A built ZIP       | Manifest, icons, splash, version, size, strings in the packaged code, packages named in the bundle metafile | Implemented: `scripts/certify-check.mjs` |
| Source  | The app's project | Imports and props the bundle cannot show                                                                    | Designed                                 |
| Device  | A Roku in the lab | Launch time, deep links, Back, memory, crashes                                                              | Designed, on top of existing lab tools   |

### Checks

| Check                                                                                                               | Layer   | How                                            | Severity                     | Status                                       |
| ------------------------------------------------------------------------------------------------------------------- | ------- | ---------------------------------------------- | ---------------------------- | -------------------------------------------- |
| Manifest present, last line ends in a newline                                                                       | Package | Read `manifest`                                | error, warn                  | Implemented                                  |
| `title` set and free of "Roku"; no `screensaver_title`                                                              | Package | Manifest                                       | error                        | Implemented                                  |
| Version numbers valid and not all zero                                                                              | Package | Manifest                                       | error                        | Implemented                                  |
| `ui_resolutions` valid and includes `fhd`                                                                           | Package | Manifest                                       | error, warn                  | Implemented                                  |
| `mm_icon_focus_hd` (290x218) present, in the ZIP, a PNG or JPEG whose name matches, right size                      | Package | Manifest and image headers                     | error (missing), warn (size) | Implemented                                  |
| `mm_icon_focus_fhd` 540x405, `splash_screen_hd` 1280x720, `splash_screen_fhd` 1920x1080, `splash_screen_sd` 720x480 | Package | Manifest and image headers                     | warn, info                   | Implemented                                  |
| `rsg_version`, with a reminder that the minimum firmware is set at upload                                           | Package | Manifest                                       | warn                         | Implemented                                  |
| ZIP at most 4 MB, with the largest entries named                                                                    | Package | ZIP size                                       | error, warn near the limit   | Implemented                                  |
| `AppLaunchComplete` beacon present, and whether in BrightScript                                                     | Package | String search                                  | error, warn                  | Implemented                                  |
| `supports_input_launch=1` and some handler for launch parameters or `roInput`                                       | Package | Manifest, string search                        | error                        | Implemented                                  |
| Memory Monitor registration                                                                                         | Package | String search in BrightScript                  | warn                         | Implemented (cannot prove a JavaScript call) |
| Prohibited calls (`LaunchApp`, `ShowChannelStoreSpringboard`, `UpdateLastKeypressTime`)                             | Package | String search in BrightScript                  | error                        | Implemented                                  |
| Ad SDK in the bundle without `bs_libs_required=roku_ads_lib` (RAF present when an ad SDK is imported)               | Package | Packages named in the metafile or source maps  | error                        | Implemented                                  |
| Payment SDK in the bundle                                                                                           | Package | Same                                           | error                        | Implemented                                  |
| Video package in the bundle: captions reminder                                                                      | Package | Same                                           | warn                         | Implemented                                  |
| Captions declared when video is used: a `textTracks` or `selectedTextTrack` prop reaches the player                 | Source  | Search the app's imports and JSX               | warn                         | Designed                                     |
| Deep-link handler present: `Linking` or Expo Router handles a `contentId` and `mediaType`                           | Source  | Search the app                                 | error                        | Designed                                     |
| Back handling: a root `BackHandler` listener that returns `true` only on the root                                   | Source  | Search the app                                 | info                         | Designed                                     |
| `AppDialog` beacons present when a pre-home dialog exists                                                           | Source  | Modal or sign-in route before the first screen | warn                         | Designed                                     |
| Missing `accessibilityLabel` on focusable controls                                                                  | Source  | A lint rule                                    | info                         | Designed                                     |
| Launch time under budget                                                                                            | Device  | Cold launches from Home                        | error                        | Designed; reuses `benchmarks/startup.mjs`    |
| Deep link journeys                                                                                                  | Device  | ECP `/launch` and `/input`                     | error                        | Designed                                     |
| Back at root exits; Back inside a modal closes it                                                                   | Device  | ECP keypresses and `active-app`                | error                        | Designed                                     |
| Video starts within 8 s                                                                                             | Device  | `VODStartComplete` on the console              | error                        | Designed                                     |
| No crash during the journeys                                                                                        | Device  | Console log                                    | error                        | Designed                                     |

The package layer is a string search, so it can miss an app whose logic is in
JavaScript and flag one that merely bundles a library. Each message says what it
could not prove.

### Exit codes and output

Exit 0 when nothing is an error, 1 when something is, 2 for a bad invocation or a file
that is not a ZIP. `--json` prints findings (`severity`, `id`, `requirement`,
`message`) and facts. The planned `react-native-roku certify` command runs the
package layer on `dist/roku-app.zip` after `build`, adds the source layer from
`roku.config.json` and the entry's imports, and takes `--device` for the lab
layer.

### Launch-time measurement plan

Roku measures launch from the OK press to `AppLaunchComplete` on a Streaming Stick+
(15 s) or a Roku Express (20 s), less any `AppDialog` time. The lab device is an
Ultra, which is faster, so a pass there proves less than it appears to.

1. Lease the device the way `benchmarks/navigation/lab.mjs` does; build the ZIP
   from a clean commit; sideload it.
2. Run `benchmarks/startup.mjs`: 12 or more cold launches from Home, each closed
   with Back, alternating with a control build if there is one. It records the
   console on port 8085 and reads `AppLaunchComplete` and `AppLaunchChainComplete`.
3. Report median, 95th percentile and worst launch, and any launch that froze.
4. Fail when the median passes the limit for the device class. On an Ultra, report
   "unverified on a certification device" and the numbers; do not claim a pass.
   Prefer a Streaming Stick+ or Express in the lab; until one exists, record the
   Ultra figures as a lower bound.
5. For a deep link, repeat with `POST /launch/dev?contentId=…&mediaType=…` and read
   `VODStartComplete` on the same console log.
6. Run long jobs through `heavy`, never faster than one launch every few seconds,
   and reboot after any Perfetto tracing (see the platform notes in
   [compatibility](compatibility.md#known-platform-behaviour)).

### Trying the package check

```sh
node scripts/certify-check.mjs dist/roku-app.zip
node scripts/certify-check.mjs dist/roku-app.zip --json --max-package-mb=4
```

`build/certify.test.mjs` builds fixture ZIPs in memory and checks each rule.

## Naming and Roku's terms

What the terms say about a library named "react-native-roku". This is a reading
of the text, not legal advice, and it quotes only what the pages say.

- The certification criteria talk about the name of an app, not of a library:
  "The app naming must not include or use the Roku name, nor may it contain any
  profane, derogatory, or misleading language." ([Certification criteria][cert],
  "Submitting apps for certification".) The Roku Pay requirements repeat it:
  "The app name may not include the name "Roku"" ([RP 1.1][payreq]), and the
  [publishing guide][publish] says the same. So an app that ships with rnr must not
  be called, for example, "Roku Player". rnr's starter is titled "React Native Roku
  Hello"; its title must change before submission.
- Roku's Trademark Guidelines (US, revised October 2014) list ROKU, ROKU READY and
  other marks, and say: "You may not use any name or trademark confusingly similar
  to the Roku Logos or any other Roku Mark. You may not use any Roku Mark in such
  proximity to any of your own trademarks or third party trademarks so as to create
  a combination or composite mark." and "You may not combine any Roku Mark with your
  own or other third party trademark to create a telescoped mark or 'mash-up' of the
  two (or more) marks." ([Roku Trademark Guidelines][tm].) Whether
  "react-native-roku" is a combination of that kind is a question the text does not
  answer.
- The guidelines also say they are "in addition to all other terms and conditions of
  your written agreement with Roku, Inc." and that "All uses of Roku Marks and Roku
  Logos must include the following general statement in a reasonably visible
  location": "ROKU, the ROKU Logo, ROKU READY, ... are trademarks and/or registered
  trademarks of Roku, Inc. in the United States and other countries." They describe
  their audience as people with a written agreement with Roku; they do not say how
  they apply to someone who has none.
- The [legal page][legal] lists the Trademark Guidelines among "Agreements and
  policies for all publishers" and says "When you enroll in the Roku Developer
  Program, you agree to comply with the applicable terms, rules, and policies that
  Roku makes available to you."
- rnr's own text has no trademark notice or statement that it is unaffiliated with
  Roku, and the repository records no permission or agreement with Roku about the name. The
  Roku SDK packages (`@roku-sdk/*`) it depends on are published by Roku under MIT.

## Sources

Read from Internet Archive snapshots of developer.roku.com (October 26, 2026),
because the site returned HTTP 403 to direct requests:

- [Certification criteria][cert] (last updated October 2026)
- [Deep linking][deep]
- [Roku advertising requirements][adreq]
- [Roku Pay integration requirements][payreq]
- [Manifest file][manifest]
- [Static Analysis tests][sa] and [Static Analysis Tool, with upcoming enforcement][sa-upcoming]
- [Channel behavior analysis tests][cba] (an older snapshot)
- [Measuring app performance][measure]
- [Closed captions][cc], [Text to speech][tts], [Bookmarking][bookmark], [Instant Resume][ir]
- [ifAppMemoryMonitor][memmon], [Memory management][memmgmt]
- [App publishing][publish], [Legal][legal]
- [Roku Trademark Guidelines (PDF)][tm]

Seen only in search summaries (not read in full): [RSG 2.0 SDK getting started][rsg]
and [overview][rsg-overview] (publishing restriction, Roku OS 16, Fall 2027),
[Screensavers][screensaver] and the autoplay policy. The owner's earlier audit of the
beta records the same restriction. The streaming specifications and hardware pages
could not be retrieved.

[cert]: https://developer.roku.com/docs/developer-program/certification/certification.md
[deep]: https://developer.roku.com/dev/docs/implementing-deep-linking
[adreq]: https://developer.roku.com/dev/docs/ad-requirements
[payreq]: https://developer.roku.com/docs/developer-program/roku-pay/roku-pay-requirements.md
[manifest]: https://developer.roku.com/dev/docs/channel-manifest
[sa]: https://developer.roku.com/dev/docs/static-analysis-tool-1
[sa-upcoming]: https://developer.roku.com/dev/docs/static-analysis-tool
[cba]: https://developer.roku.com/docs/developer-program/certification/cert-tests/channel-behavior-analysis-tool.md
[measure]: https://developer.roku.com/dev/docs/measuring-channel-performance
[cc]: https://developer.roku.com/dev/docs/closed-caption
[tts]: https://developer.roku.com/docs/developer-program/media-playback/text-to-speech.md
[memmon]: https://developer.roku.com/dev/docs/ifappmemorymonitor
[memmgmt]: https://developer.roku.com/dev/docs/memory-management
[bookmark]: https://developer.roku.com/dev/docs/bookmarking
[ir]: https://developer.roku.com/dev/docs/instant-resume
[publish]: https://developer.roku.com/dev/docs/channel-publishing-guide
[legal]: https://developer.roku.com/dev/docs/legal
[tm]: https://image.roku.com/w/docs/RokuTrademarkGuidelines.pdf
[rsg]: https://developer.roku.com/dev/docs/rsg-sdk-standing-docs-getting-started-first-app
[rsg-overview]: https://developer.roku.com/dev/docs/rsg-sdk-standing-docs-getting-started-overview
[screensaver]: https://developer.roku.com/dev/docs/screensavers
