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
