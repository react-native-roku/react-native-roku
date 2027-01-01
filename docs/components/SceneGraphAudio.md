# SceneGraphAudio

[Component reference](README.md) · [Source](../../src/media/SceneGraphAudio.ts) · [Tests](../../src/media/SceneGraphAudio.test.ts)

Let a viewer preview a sound with Select. Mount the resource on demand
and remove it to stop the preview. Pass a valid source such as
`{ uri: "pkg:/sounds/tap.wav", format: "wav" }` for an effect included
in your channel. Remount the panel for a different source.

```tsx
import { useState } from "react";
import { Button, Text, View } from "react-native";
import { SceneGraphAudio, type SceneAudioSource } from "react-native-roku/media";

export default function AudioPreview({ source }: { source: SceneAudioSource }) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState("Choose Play to hear a sample");
  function close(message: string) {
    setOpen(false);
    setStatus(message);
  }
  function toggle() {
    if (open) return close("Preview closed");
    setStatus("Waiting for audio");
    setOpen(true);
  }
  return (
    <View>
      {open && (
        <SceneGraphAudio
          source={source}
          onObservation={({ kind, snapshot }) => {
            if (kind === "error") return close("Audio unavailable");
            if (snapshot.state === "finished") return close("Sample finished");
            if (snapshot.state === "stopped") return close("Sample stopped");
            if (snapshot.state !== "none") setStatus(snapshot.state);
          }}
          onError={() => close("Audio command failed")}
        />
      )}
      <Text>{status}</Text>
      <Button title={open ? "Stop" : "Play"} onPress={toggle} />
    </View>
  );
}
```

## Roku limits

The [experimental media entry](../api-stability.md#experimental) accepts
`mp3`, `mp4`, `flac`, `hls` and `es.aac-adts` streams. Specify a valid
HTTP(S) or `pkg:/` URI. Seek in seconds. The default position interval
is 250 ms. Zero disables position notifications. A stream mounted
with `paused={true}` can still prebuffer. The example waits to mount
until the viewer chooses Play.

`wav` selects a [sound effect](../../src/media/SceneGraphSoundEffect.ts).
Use a packaged PCM WAV without request headers. Pause stops it and
playing again restarts it. Only seek to zero. The effect provides no
playback clock. Ready and playing are separate observations. A
`loadStatus` of `ready` can leave `snapshot.state` at `"none"`. Wait
for `"playing"` before reporting that playback started. See the
[packaged effect test](../../src/media/imperativeAudio.test.ts).

## Troubleshooting

- The [stream session](../../src/media/audioSession.ts) can publish
  `kind: "error"` for a native error code or message before a state
  change. The sample closes on the first such observation. Keep raw
  messages out of the interface.
- Handle deferred stream command failures with `onError`. A mounted
  ref command can throw directly. Catch it at the call site. Validation
  can also throw during render. Check the URI, format, request headers
  and notification interval before mounting.
- `getCurrentPosition()` rejects with `C31_AUDIO_POSITION` before a
  stream reports a position and always rejects for WAV. A nonzero WAV
  seek throws `C31_AUDIO_SEEK`. Use a stream for a scrubber.
