# SceneGraphAudio

[Component reference](README.md) · [Source](../../src/media/SceneGraphAudio.ts) · [Tests](../../src/media/SceneGraphAudio.test.ts)

This example expects a valid MP3 URI. The button changes the requested
transport state. The text reports what the decoder has sent. Remount
the panel for a different source to clear the previous status.

```tsx
import { useState } from "react";
import { Button, Text, View } from "react-native";
import { SceneGraphAudio } from "react-native-roku/media";

export default function AudioPreview({ uri }: { uri: string }) {
  const [paused, setPaused] = useState(true);
  const [status, setStatus] = useState("Waiting for audio");
  return (
    <View>
      <SceneGraphAudio
        source={{ uri, format: "mp3" }}
        paused={paused}
        onObservation={({ kind, snapshot }) => {
          setStatus(kind === "error" ? "Audio unavailable" : snapshot.state);
        }}
        onError={() => setStatus("Audio command failed")}
      />
      <Text>{status}</Text>
      <Button title={paused ? "Play" : "Pause"} onPress={() => setPaused(!paused)} />
    </View>
  );
}
```

## Roku limits

The [experimental media entry](../api-stability.md#experimental) accepts
`mp3`, `mp4`, `flac`, `hls` and `es.aac-adts` streams. Specify a valid
HTTP(S) or `pkg:/` URI. Seek in seconds. The default position interval
is 250 ms. Zero disables position notifications.

`wav` selects a [sound effect](../../src/media/SceneGraphSoundEffect.ts).
Use a packaged PCM WAV without request headers. Pause stops it and
playing again restarts it. Only seek to zero. The effect provides no
playback clock. Ready and playing are separate observations.

## Troubleshooting

Use `onObservation` for decoder errors and `onError` for host or command
failures. If validation fails before playback, check the URI, format,
request headers and notification interval. For a WAV, remove position
polling. `getCurrentPosition()` rejects with `C31_AUDIO_POSITION`.
