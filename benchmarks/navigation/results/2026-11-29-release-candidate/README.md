# Release candidates 1.0.0-rc.1, rc.2 and rc.3, November 29, 2026

Roku Ultra 4850X, Roku OS 16.0.4, SDK 2.19.1. Branch `release/1.0`. Raw results
are outside the repository, in `.local/release-1.0-20261129/` of the
standalone checkout.

The checks ran on these builds of the branch, in this order. Each later build
adds only the fixes named; the tag has the same runtime code as `e0ac3ce`.

| Build         | What it adds                                                                                                                              | Checks                                                                            |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `af235da`     | the merged release branch                                                                                                                 | residency soak, end-user soak                                                     |
| `7e6a9fe`     | review fixes to the React Navigation adapters, `Animated` listeners and the build's subpath check; the font and tab-bar focus fixes below | both React Navigation apps by hand, navigation soak (120 rounds)                  |
| `15c2d72`     | the video fixes below                                                                                                                     | video soak (25 rounds), focus timing, cold start                                  |
| `9840450`     | a key kept while a new screen waits for its first focus                                                                                   | video soak (50 rounds), navigation soak (240 rounds), focus diagnostic (60 tries) |
| `e0ac3ce`     | keys replayed after a late focus report                                                                                                   | the failing step 150 times, the gates                                             |
| `v1.0.0-rc.1` | the version, the changelog date, these docs, and fixes to the release and fixture scripts (no runtime change)                             | the device checks of the release archive, `pnpm check`                            |
| `aa3ff3f`     | the text raster fix (rc.2)                                                                                                                | A large app's fixture build by hand, the settings journey A/B                     |
| `v1.0.0-rc.2` | the settings fixture's raster line, the release workflow fixes, the version and these docs                                                | the device checks of the release archive, `pnpm check`                            |
| `ded17a2`     | native text drawing: runs, shadows and the PNG on the device (rc.3)                                                                       | A large app's fixture build, timed and compared with rc.2                         |
| `v1.0.0-rc.3` | the settings fixture's shadowed line, the version and these docs                                                                          | the device checks of the release archive, `pnpm check`                            |

The [release archive](#release-archive) section lists the checks the release
needs; they ran on the exact archive the release workflow packed from each tag.

## Native text drawing (rc.3)

With rc.2 a large app's fixture build started, but slowly. Timing prints in the
raster task showed that native work was small: about 11 requests at startup,
0.1–0.15 s each. The time went to JavaScript between requests: copying each
bitmap's RGBA, colouring it, blurring its shadow (the app's titles and
descriptions carry radius 4–8 shadows) and encoding a PNG. After the detail
page's 1080×388 title mask came back, the next request waited 24 s.

rc.3 adds a native `draw` operation that takes the text's runs with their
fonts, colours and shadows, draws the shadows on their own layer, blurs it
with bilinear halvings and doublings, draws the ink over it and writes the
PNG. Measured on the Ultra with the app's fixture build (patched with the same
native code and JavaScript):

| Measure                                        |   rc.2 | native drawing |
| ---------------------------------------------- | -----: | -------------: |
| `AppLaunchComplete`                            | 66.1 s |         33.5 s |
| first detail page, cold (Select to its labels) | 37.0 s |          2.8 s |
| one shadowed 1080×388 title                    |  ~24 s |         0.24 s |

Screens match rc.2: on the home hero and the detail title the mean luminance
difference of the screenshots is 0.75–3.4 of 255, at glyph edges and within
JPEG noise. On the lighter settings fixture an early version drew shadows
too light, because the device's blend ignores destination alpha; the canvas
is now cleared to the shadow's RGB, and the shadowed line's mean luminance
matches rc.2 (59.0 against 59.5). The rest of the app's startup is its own
JavaScript, not the raster.

## Text raster fix (rc.2)

After rc.1 was published, a large TV app was sideloaded on the Ultra. It
stayed blank: startup failed with `C04_RASTER_TIMEOUT`. Its 0.3.0-alpha.0
build failed the same way, so this was not new in rc.1. Text with
`letterSpacing` or a text shadow is drawn by the native text raster, and none
of the release checks drew any.

Prints added to the channel's raster task showed where the time went for one
764×58 mask at size 16: font, bitmap, drawing and PNG readback finished at
once, and the alpha extraction, `roRegex.replaceAll` over 354,496 characters of
hex text, returned after **74,385 ms**. The request deadline is 20 s.

Returning the RGBA bytes instead (`getByteArray`, `toBase64String`) took 3 ms
for a 177,248-byte mask and 6 ms for a 365,632-byte one; whole requests took
134–292 ms. With that change the app's fixture build reached
`RNR_HOST_READY`, drew Home, moved focus, opened a detail page and returned
to Home with Back, focus restored at each step. It is slow: 40 s to
`AppLaunchComplete` and 20–30 s to open the detail page, because its
letter-spaced text makes many such requests (a known limitation in the
release checklist).

The settings fixture now has a 1,804-pixel-wide letter-spaced line, and the
settings journey waits for its raster Poster to load:

| Archive         | Settings journey                                                 |
| --------------- | ---------------------------------------------------------------- |
| 1.0.0-rc.1      | fails: "Expected native state: initial" (the screen stays blank) |
| fix (`aa3ff3f`) | passes all five steps                                            |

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

## End-user soak

What a person does with a channel, 120 times in a row: launch the catalog
cold, wait until it is drawn, press ten navigation keys over 12 seconds, press
Back on the first screen to close it, and launch again. Four blocks of 30
sessions, about 18.6 s per session.

| Sessions | Did not start | Closed by Back |  Gone after Back |   `Main` running |   Catalog drawn | Console errors |
| -------: | ------------: | -------------: | ---------------: | ---------------: | --------------: | -------------: |
|      120 |             0 |            120 | 275 ms (270–283) | 508 ms (p95 534) | 5.5 s (max 5.6) |              0 |

Times are medians from the launch command (or the Back key) on the lab host.
Every session closed with `EXIT_USER_NAV` and none needed a forced close.

## React Navigation apps

Two small react-native-tvos apps that use React Navigation as documented, with
no Roku-specific code, installed from a packed archive of the branch:

- **Native stack** (`@react-navigation/native-stack`, no focus code): the
  launch focuses the first item; Select opens the next screen with focus on
  its first button; each Back pops one screen with focus back on the control
  that opened it; Back on the first screen closes the channel.
  The [navigation soak](#library-soaks) repeats this journey.
- **Bottom tabs around a JavaScript stack** (`@react-navigation/bottom-tabs`
  and `@react-navigation/stack`), run on a device for the first time. On the
  first try it did not render: React Navigation's default theme asks for the
  `sans-serif` font family. With the font fix below, the launch focuses the
  first item; Select pushes the next card with focus on its first button;
  during the pop both cards are mounted, so the card below shows while the top
  one leaves; focus returns to the opener, also through the screen's own
  `goBack()` button; the remote moves into the tab bar and switches tabs; Back
  on the second tab returns to the first; Back on the first screen closes the
  channel.

## Library soaks

The same apps, driven over ECP and checked through the device's UI tree at
every step. Resident memory (`chanperf`) and SceneGraph nodes were sampled
during the runs.

**Navigation** (`navapp`, React Navigation native stack): a round is Down,
Select (Details, focus on its first button), Select (More), Back, Back (focus
back on the opener), Up.

| Build     | Rounds | Failed | Resident memory                                                | SceneGraph nodes     |
| --------- | -----: | -----: | -------------------------------------------------------------- | -------------------- |
| `7e6a9fe` |    120 |      0 | 53 MiB at start, 65.5 at round 40, 70.2 at 120                 | 31 to 514, no growth |
| `9840450` |    240 |      0 | 53 MiB at start, 68.9 at 80, 70.4 at 120, 71.4 from 200 to 240 | 31 to 675, no growth |

Memory grows while the JavaScript heap reaches its working size and then
levels off. A host probe of 400 rounds of two pushes and two Backs, with the
heap measured after garbage collection, found nothing retained per round
except React Navigation's own: its event emitter keeps an empty listener list
and a route key for each screen it has opened, under 100 bytes each, on every
platform.

**Video** (`tvapp2`): a round opens `expo-video` from the menu, waits until it
plays, closes it with Back, then does the same with `react-native-video`, so
each round starts and stops two players.

| Build     | Rounds | Failed | Resident memory                            | SceneGraph nodes        |
| --------- | -----: | -----: | ------------------------------------------ | ----------------------- |
| `15c2d72` |     25 |      1 | 55 MiB at start, 76 to 81 MiB from round 5 | 283 to 1,025, no growth |
| `9840450` |     50 |      1 | 55 MiB at start, 77 to 82 MiB from round 5 | 283 to 1,025, no growth |

Both failures were the same lost key, explained and fixed below; neither was a
playback failure.

## Focus timing and cold start

`benchmarks/compare.mjs` on `15c2d72` against a control, `97c4a19` (the tip of
`lab/faster-runs`: Yoga 2 and the lab tools, before the library adapters and
focus recovery). Focus timing alternates control and candidate launches
(C B B C) and reads Perfetto traces: on the shelf, the time from key-down to
the screen update that shows the new card; on the holdout screen, to the
update after the move's commit. The tables give the mean of the per-launch
medians and p95s. The deep 64-card route passed. The run rebooted the Roku
after its traced steps and restored the idle channel.

| Focus timing                                           | Candidate median | Control median | Candidate p95 | Control p95 |
| ------------------------------------------------------ | ---------------: | -------------: | ------------: | ----------: |
| 24-card shelf (4 launches each, 29 moves per launch)   |           6.4 ms |         6.4 ms |        7.4 ms |      7.6 ms |
| Holdout FlatList (2 launches each, 6 moves per launch) |          10.1 ms |         9.3 ms |      145.9 ms |    143.4 ms |

The shelf is unchanged: per-launch medians 6.32 to 6.53 ms against 6.20 to
6.62 ms. On the holdout screen the candidate is slower by under a millisecond
in every launch (9.75 and 10.38 ms against 9.23 and 9.46 ms); the previous pass
on `226e5e7` measured 9.5 against 9.1 ms. Its p95 is the move that mounts new
rows, about 145 ms in both builds.

| Cold start (12 launches each, none frozen) | `AppLaunchComplete` | `Main` to host ready |
| ------------------------------------------ | ------------------: | -------------------: |
| Control                                    |            2,925 ms |             2,670 ms |
| Candidate                                  |            2,793 ms |             2,536 ms |

The starter launches about 130 ms sooner than the control, as in the previous
pass (2,830 against 2,964 ms), most likely because its JavaScript is 6% smaller
(646 against 688 KB) now that unused modules leave the bundle, and Roku
compiles it at every launch.

## Found and fixed in this pass

Each fix has a host test that failed first.

- **System font names.** React Navigation's theme uses `sans-serif` and
  `sans-serif-medium`, and iOS code uses `System`. These failed with
  `C04_FONT_ASSET`, so an app with bottom tabs did not render. They now draw
  in the app's default family, and the suffixed names choose their weight.
- **Focus after visiting a tab bar.** Focus recovery returned focus to the
  most recent control that could take it, so after the user had visited the
  tab bar and then opened a screen from the content, focus went to the tab bar
  instead of the new screen. It now returns focus only to a control that was
  covered since it had focus (the opener), else the top-left control, as tvOS
  and Android TV do. Focus is also remembered as soon as the device reports
  it, so an opener that a push hides right away is still found on Back.
- **Keys lost while the JavaScript thread is busy.** Both video soak failures
  were the same: right after a player screen closed and the menu remounted,
  two Downs left focus on the second menu item instead of the third. A
  diagnostic build that logged every focus request and observation (60 tries,
  one failure) showed why. The remount kept the JavaScript thread busy for over
  a second, so both Downs arrived together; the first requested the next item,
  and the second queued behind it. The request's 250 ms observation deadline
  then ran before the device's report, which was already waiting, and
  abandoning the request dropped the queued Down. Keys queued behind a request
  whose deadline passed are now replayed when the requested focus is observed,
  and dropped if focus lands anywhere else. With the fix (`e0ac3ce`), the same
  step passed 150 times in a row, where the builds before it lost a Down in 3
  of 135 tries. A related case found on the host is fixed too: a key pressed
  while a new screen waits for its first focus is kept until that focus
  arrives.
- **Video sources.** An independent review of the adapters found that a
  request header Roku refuses failed the render instead of reporting
  `onError` (react-native-video) or the error status (expo-video); that a new
  `source` object changing only fields Roku ignores fired `onLoadStart` again
  with no `onLoad` after it; and that `replace()` with a second failing source
  left an expo-video player idle. All three are fixed. The review's other
  findings are recorded as limitations: transparent native-stack
  presentations hide the screen below, and a failed Metro build does not
  explain native-only libraries (its build warnings do).

## Release archive

The checks the release needs run on the exact archive that the release
workflow made from the tag (`v1.0.0-rc.1`, `v1.0.0-rc.2`, then `v1.0.0-rc.3`; see
[maintenance](../../../../docs/maintenance.md#versions-and-releases)), each
from a build of that archive made with `benchmarks/consumers/prepare.mjs`:

- the device smoke test (the clipping screen: launch, two Selects, its text
  and a screenshot, no console errors, the device restored);
- the image, settings (from rc.2 with a letter-spaced raster line, from rc.3
  also a shadowed one),
  saved-settings and catalog journeys, untraced;
- the physical clipping check, 24 corner observations.

`pnpm release:device-evidence` checks every receipt against the archive's
SHA-256 and the device, and writes `release-evidence/device.json`, which
`release.yml` takes as its `device-evidence` input. The archive records the
tagged commit, and this file is part of that commit, so the archive's SHA-256
and the results of these checks are in `release-evidence/device.json` and the
release notes, not here.

## Host checks

`pnpm check` passes on the tagged commit: format, types, 1,890 unit tests (one
skipped), 239 build tests, the package, the compatibility registry,
independence, 32 navigation tests, and the packed consumer, SDK, development,
Metro, Metro development and fast refresh lanes on one packed archive. The API
check classifies 76 exports: 16 stable, 42 experimental and 18 internal.
