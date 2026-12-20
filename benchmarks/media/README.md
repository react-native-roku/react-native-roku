# Video playback on a Roku

A device journey for `SceneGraphVideo` (`react-native-roku/media`): one 60 s clip
from this machine, as HLS and as MP4, played by the `video` consumer fixture
(`benchmarks/consumers/Video.tsx`). For each form the journey checks start,
pause, resume, a 20 s forward and a 10 s back seek through the app's own labels
and, independently, through ECP `/query/media-player`; then a source switch,
Stop, and Back to Home. It writes `report.json` with every step's expectation,
observation and time, and the raw media-player replies.

```sh
benchmarks/media/generate.sh                      # once: .local/media-fixture (about 55 MB)
node benchmarks/media/serve.mjs &                 # port 8099, HTTP ranges for MP4
node benchmarks/fixtures.mjs "$ARCHIVE" "$RUN/fixtures" --only=video
ROKU_HOST=… ROKU_DEV_PASSWORD=… node benchmarks/media/video-journey.mjs \
  "$RUN/fixtures/video/fixture.zip" "$RUN/video" [--console]
```

The fixture reaches the server at `ROKU_MEDIA_ORIGIN` (default: this host's LAN
address, port 8099); the Roku must be able to open it. `--console` also records
the fixture's `RNR_VIDEO` lines from port 8085, which accepts one client, so do
not run it alongside another console reader. `node --test
benchmarks/media/video-journey.test.mjs` checks the parsers and runs the whole
journey against a local ECP double (`fake-roku.mjs`).

First device result (Roku Ultra 4850X, Roku OS 16.0.4, November 28, 2026): all
32 steps passed in 43 s. Playback started 0.66–0.68 s after the source was set,
pause and resume reached the app in about 0.4 s, and seeks landed within 0.5 s
of their targets (HLS +20 s from 7.0 s: 27.0 s; MP4: 28.5 s from 8.0 s).

## Expo Video replacement and disposal

Use the same server and archive to build the Expo screen separately.

```sh
node benchmarks/fixtures.mjs "$ARCHIVE" "$RUN/expo" --only=expo-video
```

Install `$RUN/expo/expo-video/fixture.zip` on a reserved device and start
console collection before opening the app. This screen runs without keys.
Read the `RNR_EXPO` records and sample ECP `media-player` and `app-ui` until
the stage label reads `release` or 90 seconds have elapsed.

1. HLS advances to three seconds. Check the pause against ECP during the
   3.5 second hold. Playback resumes. Two consecutive seeks request 15 and
   26 seconds. A native update near 26 starts the next session.
2. MP4 must advance from the start twice, including after replacement with
   the same address. The third session seeks to 52 seconds and runs to the end.
3. Expect one first frame per session, duration over 50 seconds, fresh
   position updates and exactly one `playToEnd` in the third session. After
   release, the view stays mounted. Check that its Video node is gone and
   ECP shows no active playback. Count errors, duplicate events and timeouts.

A command record shows intent. Only observations count as playback evidence.
The same-address retry exercises session isolation, not network recovery.

For an offline check, save the JSON payloads of the console records in order
as an array. At roughly half-second intervals record one JSON object per
line with `at` (elapsed ms), `xml` (raw media-player response), `stage` (the
label) and `video` (whether app-ui contains a Video node). Run
`node benchmarks/media/check-expo.mjs EVENTS.json ECP.jsonl`. This checks
adapter events and a second view of native state. It cannot establish when
a frame appeared at the display.

## Failed load and track selection

Generate the clip above first, then run the following from the package root.
Use a fresh media directory. The server must return a real 404 for
`missing.mp4`. Set `ROKU_MEDIA_ORIGIN` to its origin as seen from the device.

```sh
benchmarks/media/generate-tracks.sh
node benchmarks/media/serve.mjs
# In another terminal
node benchmarks/consumers/prepare.mjs "$ARCHIVE" "$RUN/tracks" tracks
```

Run the fixture ZIP on a development device. Record the JSON after each
`RNR_TRACK` console marker in order as an array in `events.json`. About twice
a second, save a JSON line with the raw media-player XML in `xml`, the
app-ui Label named `stage` in `stage` and whether app-ui contains a Video
node in `video`. Keep sampling for four seconds after disposal. Run
`node benchmarks/media/check-tracks.mjs events.json samples.jsonl`.

An error must precede recovery. A failed source must never count as an end.
The second source must expose audio and caption selection changes, settle
the latest of two rapid seeks and finish after the final seek. Check the
observed native position at each stage and the absence of a Video node
after disposal. Track selection does not establish audible output, visible
captions or uninterrupted playback during a switch.
