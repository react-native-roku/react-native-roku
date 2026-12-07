# Roku channel certification

Last reviewed December 6, 2026. This checklist tracks rnr's submission
readiness using the production [TV Reference](../examples/tv-reference/README.md)
package and the [Roku certification criteria][cert]. Roku's [SDK guide][rsg]
says that apps built with RSG 2.0 cannot publish to the Streaming Store during
the SDK beta. The Developer Dashboard determines the result of Static Analysis.

- **Done** means the listed implementation or package check has host evidence.
- **Open** means work, device evidence or a Dashboard result is pending.
- **N/A** means the reference channel lacks the feature or usage that triggers
  the requirement. Check the row again when preparing a different app.

## Checklist

### Platform and process

| ID  | Requirement                                                                                                                   | Source                                                        | Status | Evidence and remaining work                                                                                                                                                            |
| --- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | Publish an app built on the RSG 2.0 SDK to the Streaming Store                                                                | [RSG getting started][rsg], [overview][rsg-overview]          | Open   | Roku's [RSG 2.0 SDK guide][rsg] bars Streaming Store publication during the SDK beta.                                                                                                  |
| P2  | Pass Static Analysis with no errors on the uploaded package                                                                   | [Static Analysis][sa]                                         | Open   | Run [Static Analysis][sa-upcoming] in the Developer Dashboard on the exact uploaded package. The local checker covers a subset of the tests.                                           |
| P3  | Sign the package and upload a `.pkg`; the developer ID must match earlier versions                                            | [Static Analysis, Channel Store][sa], [publishing][publish]   | Open   | The CLI writes an unsigned ZIP. The channel owner must sign it with the previous developer key when updating an app and upload the signed package.                                     |
| P4  | Test on several Roku models, including low-power ones                                                                         | [Certification, Testing apps][cert]                           | Open   | [Recorded journeys](compatibility.md#device-evidence) cover an Ultra. Complete certification tests on the target models, including a low-power model.                                  |
| P5  | Be available on every Roku model that receives the current Roku OS                                                            | [Certification, Platform and model constraints][cert]         | Open   | The SDK needs Roku OS 16.0 or later. Compare the supported model list with Roku's current OS coverage before submitting.                                                               |
| P6  | Use current APIs; deprecated or prohibited calls fail certification (`LaunchApp`, ECP from the app, `UpdateLastKeypressTime`) | [Certification, Developing apps][cert], [Static Analysis][sa] | Done   | The [package checker](../scripts/certify-check.mjs) scans the generated BrightScript for prohibited calls. `Linking.openURL` rejects in [the adapter](../src/react-native/linking.ts). |

### Performance

| ID  | Requirement                                                                                                    | Source                                                                             | Status | Evidence and remaining work                                                                                                                                                                                                                                                 |
| --- | -------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F1  | Fire `AppLaunchComplete` once the home screen is rendered                                                      | [3.2][cert], [Measuring performance][measure], [Static Analysis][sa]               | Open   | [The SDK host](../src/scene/createRokuHost.ts) signals `AppLaunchComplete`. Confirm the Dashboard recognizes the JavaScript signal and time it against the fully rendered screen.                                                                                           |
| F2  | Launch to a fully rendered home screen in 15 s on a Streaming Stick+ (20 s on a Roku Express)                  | [3.2][cert], [Channel Behavior Analysis][cba]                                      | Open   | [Earlier launch results](stable-release.md) cover an Ultra. Measure from OK to the first usable screen on a certification model.                                                                                                                                            |
| F3  | Fire `AppDialogInitiate` and `AppDialogComplete` around any login, profile or EULA dialog before the home page | [3.2][cert], [Measuring performance][measure]                                      | Open   | [TV Reference](../examples/tv-reference/src/App.tsx) uses [the launch dialog API](getting-started.md#launch-beacon) for its startup profile picker. The host tests cover ordering. Verify the physical console and the in-app profile switch.                               |
| F4  | Respond to remote presses and move between tiles within 250 ms                                                 | [3.5][cert]                                                                        | Open   | [Focus benchmarks](tv-focus-performance.md) document the host and earlier device timings. Record the release build on its target devices.                                                                                                                                   |
| F5  | Scene-to-scene transitions within 3 s; a loading indicator after 3 s; respond to a request within 10 s         | [3.3, 3.4][cert]                                                                   | Open   | TV Reference models delayed transitions in [Detail.tsx](../examples/tv-reference/src/Detail.tsx). Measure the release build and verify a loading indicator for slow transitions.                                                                                            |
| F6  | Start playing within 8 s of the request (10 s on a Roku Express)                                               | [3.6][cert], [Channel Behavior Analysis][cba]                                      | Open   | [The adapter](../src/media/SceneGraphVideo.ts) uses the Roku Video node. Time representative production streams and their CDNs on the certification models.                                                                                                                 |
| F7  | Package size of 4 MB or less                                                                                   | [3.7][cert], [Static Analysis, Package][sa]                                        | Done   | The production TV Reference ZIP is 1,095,168 bytes with maps and build metadata kept on the host. Run the [ZIP check](../scripts/certify-check.mjs) on each channel before submission.                                                                                      |
| F8  | No frequent crashes, rebuffering or other material performance problems                                        | [3.1][cert]                                                                        | Open   | [Prior soak evidence](compatibility.md#device-evidence) covers the Ultra. Run release journeys with representative streams and record freezes and rebuffering.                                                                                                              |
| F9  | Register for the Memory Monitor APIs (`roAppMemoryMonitor`); an error since October 1, 2026                    | [Static Analysis, upcoming enforcement][sa-upcoming], [ifAppMemoryMonitor][memmon] | Done   | [The device task](../native/components/RNRDeviceFactsTask.brs) registers with [Memory Monitor][memmon], forwards pressure to `AppState`, and falls back to `roDeviceInfo` if registration fails. The package checker sees the registration.                                 |
| F10 | Keep texture memory in check (size images to their display size)                                               | [Memory management][memmgmt]                                                       | Open   | The [asset loader](../build/assets.cjs) can cap source dimensions. Check texture usage with each app's images at representative display sizes.                                                                                                                              |
| F11 | Keep focus on the Video node during full-screen playback when nothing is over it                               | [Channel Behavior Analysis][cba]                                                   | Open   | [SceneGraphVideo](../src/media/SceneGraphVideo.ts) requests native focus for full-screen controls when the video is uncovered. [Host tests](../src/media/reactNativeVideo.test.ts) cover focus request, observed ownership and return. Confirm focus on the release device. |

### App operation

| ID  | Requirement                                                                                | Source                                                          | Status | Evidence and remaining work                                                                                                                                                                     |
| --- | ------------------------------------------------------------------------------------------ | --------------------------------------------------------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| O1  | Back returns to the previous screen; Back on the home screen exits to the Roku home screen | [4.6][cert]                                                     | Done   | [Back lifetime tests](../src/react-native/NativeInput.backLifetime.test.ts) cover handler ordering and removal. [Device evidence](compatibility.md#device-evidence) records the root exit path. |
| O2  | At most one confirmation dialog before exiting                                             | [4.6][cert]                                                     | N/A    | TV Reference has no exit confirmation. Apps using one can call `BackHandler.exitApp()` from the confirm action.                                                                                 |
| O3  | Roku reserves the Options (`*`) button during video playback                               | [4.4][cert]                                                     | Open   | The adapter can let the focused native Video handle Options. Verify the system caption dialog on a release device during full-screen playback.                                                  |
| O4  | Do not override the system screen saver; no in-app screen saver                            | [4.5][cert], [Static Analysis][sa], [Screensavers][screensaver] | Done   | The keep-awake adapter is a no-op and the generated [manifest](../build/project.mjs) leaves the system screensaver in control.                                                                  |
| O5  | App updates keep saved data and do not ask users to sign in again                          | [4.1][cert]                                                     | N/A    | TV Reference has no sign-in. Apps with accounts must test an update using the same signing identity and storage namespace.                                                                      |
| O6  | No nested apps, browsers, embedded screens or links to other apps                          | [2.4, 5.3][cert]                                                | Done   | The renderer has no browser or nested-app launcher. See the [Linking adapter](../src/react-native/linking.ts) and [package checker](../scripts/certify-check.mjs).                              |
| O7  | No proxying, relaying or third-party data collection through the device                    | [4.15][cert]                                                    | N/A    | [TV Reference](../examples/tv-reference/README.md) runs offline with local assets. A submitting app owns its data policy and network traffic.                                                   |
| O8  | Roku voice keyboards for email, PIN and password entry                                     | [4.12][cert], [Static Analysis][sa]                             | Open   | [Device evidence](compatibility.md#device-evidence) covers native text entry. Verify email, PIN and password layouts with a voice remote in the submitting app.                                 |
| O9  | Follow Roku's autoplay policy                                                              | [4.8][cert]                                                     | N/A    | TV Reference has no autoplay. An app with previews or autoplay must check Roku's policy.                                                                                                        |
| O10 | Bookmark VOD content longer than 15 minutes and keep bookmarks 30 days                     | [4.10][cert], [Bookmarking][bookmark]                           | N/A    | TV Reference has no VOD library. Apps with qualifying content must save and retain position from the player's progress events.                                                                  |

### Media and accessibility

| ID  | Requirement                                                                                                                         | Source                             | Status | Evidence and remaining work                                                                                                                                                                                               |
| --- | ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M1  | Closed captions where required: follow the global caption setting; offer On, Off, On instant replay, On mute; keep captions in sync | [4.8][cert], [Closed captions][cc] | Open   | [Caption track tests](../src/media/reactNativeVideo.test.ts) cover discovery, selecting a track by language and disabling captions. Verify the global On, Off, On replay and On mute modes with real streams.             |
| M2  | Show thumbnails during trick play for VOD longer than 15 minutes                                                                    | [4.7][cert]                        | Open   | [The video adapter](compatibility.md#video-through-react-native-video) supplies BIF URIs to the native player and enables trick play. Verify thumbnails with a long VOD stream on the release device.                     |
| M3  | Instant replay rewinds 10 to 25 s, and captions show during the replay                                                              | [4.9][cert], [Closed captions][cc] | Open   | Opt into [native Video controls](compatibility.md#video-through-react-native-video) for Roku-handled replay and system captions. Verify the replay distance, resume and On replay caption interval on the release device. |
| M4  | Audio descriptions and screen reader support where the law requires them                                                            | [4.8][cert], [Text to speech][tts] | Open   | [The SDK host](../src/scene/createRokuHost.ts) speaks labels through Audio Guide. Verify narration with a physical device and supply description tracks where applicable.                                                 |
| M5  | Implement every Roku voice control when the app averages more than 5 million streaming hours a month                                | [4.11][cert], [Manifest][manifest] | N/A    | TV Reference is a lab fixture and has no Streaming Store usage. A qualifying app needs Roku voice commands tested in playback.                                                                                            |
| M6  | Continue Watching, above 5 million (US) or 1 million (elsewhere) streaming hours a month                                            | [4.13][cert]                       | N/A    | TV Reference is below the streaming-hours threshold. A qualifying app needs a Roku feed and Continue Watching integration.                                                                                                |
| M7  | Instant Resume, above 5 million streaming hours a month in the US; a Static Analysis error from October 1, 2026                     | [4.14][cert], [Instant Resume][ir] | N/A    | TV Reference is below the threshold. `instantResume` is opt-in due to the early-suspend hang documented in [the config](../build/project.d.mts).                                                                          |

### Accounts and purchases

| ID  | Requirement                                                                                                              | Source                                            | Status | Evidence and remaining work                                                                                                                              |
| --- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U1  | Sign-up and sign-in on the device; no external web pages or off-device activation                                        | [2.2][cert], [RP 4.1][payreq]                     | N/A    | TV Reference has no authentication. Apps with accounts must test sign-up and sign-in with their device form.                                             |
| U2  | Show Roku's Request for Information (`getUserData`) screen during sign-up and sign-in                                    | [RP 2.1, ADS 1.5][payreq]                         | N/A    | TV Reference has no sign-up or sign-in. The [test ChannelStore](../native/components/RNRTestChannelStore.brs) does not provide a publishing integration. |
| U3  | Automatic Account Link, above 1 million streaming hours a month for apps with sign-in                                    | [4.2][cert], [Static Analysis][sa]                | N/A    | TV Reference has no account and is below the threshold. Qualifying apps must integrate Automatic Account Link.                                           |
| U4  | Roku Event Dispatcher for authentication status; sign-up abandonment events above 5 million hours                        | [4.3][cert], [RP 4.4][payreq]                     | N/A    | TV Reference has no account or measured streaming hours. Qualifying apps must emit the Roku Event Dispatcher events.                                     |
| U5  | Instant Signup for SVOD apps above 10 million streaming hours a month                                                    | [2.3][cert]                                       | N/A    | TV Reference is neither SVOD nor above the threshold. Qualifying apps must implement Instant Signup.                                                     |
| U6  | Use Roku Pay for transactional content and in-app purchases, and no other payment method                                 | [2.1, 2.5][cert], [Roku Pay requirements][payreq] | N/A    | TV Reference sells nothing. Apps that sell access must use Roku Pay.                                                                                     |
| U7  | Entitle purchases across all devices on the Roku account (`getAllPurchases`, `validate-transaction`)                     | [RP 4.3][payreq]                                  | N/A    | TV Reference grants no purchase entitlement. A paid app must check all purchases and validate transactions on its server.                                |
| U8  | On-device upgrades and downgrades                                                                                        | [2.2][cert], [RP 4.2][payreq]                     | N/A    | TV Reference has no plan tiers. Apps with paid tiers must support changes on the device.                                                                 |
| U9  | Enhanced Subscription Recovery (`getAllPurchases` and `doRecovery`); a Static Analysis error for apps with subscriptions | [RP 4.5][payreq], [Static Analysis][sa]           | N/A    | TV Reference has no subscription. Subscribing apps need Enhanced Subscription Recovery.                                                                  |
| U10 | Product groups, multiple-purchase protection, 15 days' notice of a price rise, product names without "Roku"              | [RP 3.1 to 3.4][payreq]                           | N/A    | TV Reference has no products. The submitting app owns product groups, prices and notices.                                                                |

### Deep linking

| ID  | Requirement                                                                                                                   | Source                                           | Status | Evidence and remaining work                                                                                                                                                                                                                                                                   |
| --- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Accept `contentId` and `mediaType` at launch and play the content for every media type                                        | [5.1][cert], [Deep linking][deep]                | Open   | [The host](../src/scene/createRokuHost.ts) delivers cold-launch URLs to `Linking.getInitialURL()`. [The parser](../src/scene/launchURL.ts) accepts URL-shaped IDs. Opaque IDs, media-type dispatch and playback still need an app integration.                                                |
| D2  | Handle deep links sent while the app runs (`roInput`) and set `supports_input_launch=1`                                       | [5.2][cert], [Static Analysis, Deep linking][sa] | Done   | [The host](../src/scene/createRokuHost.ts) publishes warm URLs as Linking events. The [reference config](../examples/tv-reference/roku.config.json) enables `inputLaunch`, and [project tests](../build/project.test.mjs) check the manifest flag. Device delivery remains a submission test. |
| D3  | Direct to Play for voice commands                                                                                             | [5.2][cert]                                      | Open   | The host provides URL delivery. Direct-to-play voice commands and their playback journey remain open.                                                                                                                                                                                         |
| D4  | Required launch behaviour: invalid link opens home; sign in first; no resume or profile screens; no deep link into other apps | [Deep linking, General app behavior][deep]       | Open   | [Expo Router tests](../src/navigation/expoRouter.test.ts) cover routing with an anchor underneath. The app owns invalid IDs, sign-in continuation and direct playback without resume or profile prompts.                                                                                      |
| D5  | Fire `AppLaunchComplete` when playback starts after a deep link                                                               | [Measuring performance][measure]                 | Open   | The [launch beacon override](getting-started.md#launch-beacon) lets a video app wait for playback. Confirm beacon order with a cold deep link.                                                                                                                                                |
| D6  | Submit sample deep links for each media type in the Developer Dashboard                                                       | [Deep linking][deep]                             | Open   | The submitting app supplies sample IDs for each media type it supports in the Dashboard.                                                                                                                                                                                                      |

### Advertising

| ID  | Requirement                                                                                                                            | Source                                                        | Status | Evidence and remaining work                                                                                                          |
| --- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| R1  | Use the Roku Advertising Framework for all video ads; fire measurement beacons from the client through it; show Roku's ad-number label | [RAF 1.1, 1.2, 1.4][adreq]                                    | N/A    | [TV Reference](../examples/tv-reference/README.md) serves no ads. An ad-supported app needs RAF integration and measurement beacons. |
| R2  | Audience measurement: `enableAdMeasurements()` with genre, id and length, for US apps not directed at children                         | [RAF 1.3][adreq], [Static Analysis][sa]                       | N/A    | TV Reference has no ads. A qualifying app must enable RAF audience measurement.                                                      |
| R3  | Pass RIDA, the limit-ad-tracking flag, the channel ID, the Roku user agent, and the child-directed flag in ad requests                 | [ADS 2.1, 2.2, 3.1, 3.2][adreq]                               | N/A    | TV Reference makes no ad requests. An ad-supported app must supply Roku ad request fields.                                           |
| R4  | During an ad break Back returns to the previous screen and fast-forward and rewind are ignored                                         | [ADS 4.1, 4.2][adreq]                                         | N/A    | TV Reference has no ad breaks. A RAF integration must verify Back and transport-key handling.                                        |
| R5  | Disclose every non-Roku SDK that shows ads or handles payments; Roku may refuse it                                                     | [ADS 1.1][adreq], [2.5][cert]                                 | N/A    | The Reference ZIP's local check reports no ad or payment package. A submitting app must disclose any such SDK.                       |
| R6  | Provide an `app-ads.txt` URL for ad-supported apps                                                                                     | [Certification, Submitting apps][cert], [Publishing][publish] | N/A    | TV Reference has no ads or app-ads.txt URL. Ad-supported apps supply the URL in the Dashboard.                                       |
| R7  | Implement the Demand API above 100,000 hours and 10,000 installs a month (US)                                                          | [ADS 1.4][adreq]                                              | N/A    | TV Reference is below the streaming-hours and install thresholds. A qualifying app needs the [Demand API][adreq].                    |
| R8  | Kids and Family apps: appropriate content, no behavioural ads                                                                          | [6.2][cert]                                                   | N/A    | TV Reference has no child-directed service or ads. Check content and ad policy if the app is listed for kids.                        |

### Manifest and store

| ID  | Requirement                                                                                                     | Source                                                                     | Status | Evidence and remaining work                                                                                                                                                                                     |
| --- | --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S1  | Non-zero version, raised for each submission                                                                    | [6.1][cert], [Static Analysis][sa]                                         | Done   | [The manifest generator](../build/project.mjs) writes the channel version. The app owner raises it with each submission.                                                                                        |
| S2  | App icon `mm_icon_focus_hd` (290x218), and `mm_icon_focus_fhd` (540x405); a missing HD icon is an error         | [Manifest][manifest], [6.4][cert], [Static Analysis][sa]                   | Done   | The [reference config](../examples/tv-reference/roku.config.json) supplies HD and FHD icons. [Project tests](../build/project.test.mjs) exercise manifest references, pixel dimensions and stale asset cleanup. |
| S3  | Splash screens `splash_screen_hd` (1280x720) and `splash_screen_fhd` (1920x1080), listed in the manifest        | [6.4][cert], [Manifest][manifest]                                          | Done   | The [reference config](../examples/tv-reference/roku.config.json) supplies SD, HD and FHD splash images. The package checker verifies the entries and pixel dimensions.                                         |
| S4  | `ui_resolutions` lists the resolutions the UI was designed for                                                  | [Manifest][manifest]                                                       | Done   | The [manifest generator](../build/project.mjs) writes `ui_resolutions=hd,fhd` by default and `fhd` for fixed FHD layouts.                                                                                       |
| S5  | `rsg_version=1.3` with a minimum firmware of 15.1.0 or later; an error from October 1, 2026                     | [Static Analysis, upcoming enforcement][sa-upcoming], [Manifest][manifest] | Open   | The SDK manifest needs `rsg_version=2.0`. [Static Analysis][sa-upcoming] lists 1.3 and minimum firmware 15.1.0 for the current publishing check. Ask the Dashboard to assess the actual SDK package.            |
| S6  | App name identifies the company, has legal rights behind it, and does not include "Roku"                        | [Certification, Submitting apps][cert], [RP 1.1][payreq]                   | Open   | The local check accepts the reference title `RNR TV Reference`. The submitting app owner must verify naming and rights.                                                                                         |
| S7  | Store listing in every supported language: name, description, 540x405 poster, up to six 1920x1080 screenshots   | [Certification][cert], [Publishing][publish]                               | Open   | The app owner supplies localized listings, a 540×405 poster and screenshots in the Dashboard.                                                                                                                   |
| S8  | Privacy policy and terms URLs, support contact, age rating, made-for-kids setting                               | [Publishing][publish], [Certification][cert]                               | Open   | The app owner supplies privacy, terms, support details, age rating and the made-for-kids setting.                                                                                                               |
| S9  | Content rules: nothing pornographic, store text suitable for all ages, CVAA for apps pre-installed during setup | [6.3, 6.5][cert]                                                           | Open   | The app owner reviews the submitted app, content and listing against [Roku's criteria][cert].                                                                                                                   |

## Prepare a channel

- Set the submission title in `displayName` and increment `version` in
  `roku.config.json`. Configure [Home icons and launch splash](#native-channel-artwork)
  and verify that the images and manifest references are in the built ZIP.
- A custom entry or React Navigation app enables running-channel link delivery
  with `"inputLaunch": true`. Expo Router enables it by default. Use
  `Linking.getInitialURL()` for a cold launch and the `url` event for a running
  channel. Route URL-shaped IDs to playback and test each advertised media type.
  An invalid link goes home, and a viewer who must sign in continues to their
  content without an intervening profile or resume prompt. [Deep linking][deep]
- For a cold deep link, hold the [launch beacon](getting-started.md#launch-beacon)
  until playback starts. When testing cold launches from Home, record both
  `AppLaunchComplete` and the first actionable focus. Report device model,
  firmware, launch failures, median, 95th percentile and worst time.
- Set `selectedTextTrack={{ type: "system" }}` to let Roku choose captions and
  use embedded captions in the stream. The adapter does not render sidecar files. Test Audio Guide with
  `accessibilityLabel` on the focusable controls, and include audio descriptions
  when required. [Closed captions][cc] · [Text to speech][tts]
- For VOD longer than 15 minutes, save `onProgress` as a bookmark and retain it
  for at least 30 days. Use that bookmark when a deep link resumes the title.
  [Bookmarking][bookmark]

### Native channel artwork

```json
{
  "icon": { "hd": "art/icon-hd.png", "fhd": "art/icon-fhd.png" },
  "splash": {
    "sd": "art/splash-sd.jpg",
    "hd": "art/splash-hd.jpg",
    "fhd": "art/splash-fhd.jpg"
  }
}
```

Paths are relative to the project. Use static PNG or JPEG files at exactly the
dimensions in S2 and S3, or 720×480 for the SD splash. rnr validates the file
and stages it under `pkg:/images/rnr-channel/` with the corresponding manifest
entry. These settings are optional for development and apply to both CLI and
custom SDK builds. [Manifest file][manifest]

### Run the package check

From a repository checkout, build TV Reference in production mode without a
device, then run the local checker:

```sh
pnpm lab:device --app=examples/tv-reference --dry-run
node scripts/certify-check.mjs examples/tv-reference/dist/roku-app.zip --json
```

For dependency checks on a production ZIP, add
`--metafile=examples/tv-reference/.roku/dist/sdk/bundle/metafile.json` from
the same build. A ZIP without the SDK metadata can still be checked for
manifest entries and size.

The checker reports an exit code of 0 for no errors, 1 for package findings
with errors, and 2 for an invalid invocation or unreadable ZIP. Its
[fixture tests](../build/certify.test.mjs) cover the package rules. Roku's
[Static Analysis][sa-upcoming] and [App Behavior Analysis][cba] run on the
uploaded package. [App publishing][publish]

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
