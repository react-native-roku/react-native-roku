# SceneGraphVideo

[Component reference](README.md) · [Source](../../src/media/SceneGraphVideo.ts) · [Tests](../../src/media/SceneGraphVideo.test.ts)

Pass the URI of a reachable MP4 clip. Keep the time unknown until the
first sample. A new clip gets fresh state by rendering `Clip` with
`key={uri}` in the parent.

```tsx
import { useState } from "react";
import { Button, Text, View } from "react-native";
import { SceneGraphVideo, videoSourceError } from "react-native-roku/primitives";

export default function Clip({ uri }: { uri: string }) {
  const [paused, setPaused] = useState(false);
  const [status, setStatus] = useState("Waiting for a sample");
  const source = { uri, format: "mp4" } as const;
  if (videoSourceError(source)) return <Text>Check the clip address</Text>;
  return (
    <View>
      <SceneGraphVideo
        source={source}
        style={{ width: 960, height: 540 }}
        paused={paused}
        onError={() => setStatus("Video command failed")}
        onObservation={({ snapshot }) => {
          const seconds = snapshot.position;
          const clock = seconds == null ? "" : " · " + Math.floor(seconds) + " s";
          setStatus(snapshot.state + clock);
        }}
      />
      <Text>{status}</Text>
      <Button title={paused ? "Resume" : "Pause"} onPress={() => setPaused(!paused)} />
    </View>
  );
}
```

## Roku limits

- Use an HTTP(S) or packaged URI and specify `hls`, `dash`, `mp4`,
  `mkv` or `ism`. Source validation can throw during render. The
  `videoSourceError` helper checks the address, start time, headers and
  [content fields](../../src/media/videoContent.ts) before mounting.
- `startPosition` and `seek` use seconds. `progressUpdateInterval` uses
  milliseconds, defaults to 250 and requests at least 100 ms. A source
  change that changes its serialized value remounts the inner video.
- `nativeControls` lets the video take focus for its own controls.
  Keep it off when the app owns the transport. A pause request and a
  reported `paused` state are distinct.
- Changing `paused` in the example submits a command in a React effect.
  A synchronous failure in that effect can throw without calling
  `onError`. For recoverable user controls, see the
  [streaming starter](../../examples/hello-roku/src/Stream.tsx). It calls
  `pause()` and `resume()` inside a guarded handler and keeps `onError`
  for deferred failures. It does not also change the `paused` prop.

## Troubleshooting

`getCurrentPosition()` can reject with `C30_VIDEO_POSITION` before the
first position. Wait for observations. Handle playback failures in
`onObservation` when `snapshot.state === "error"`. The state can arrive
before the details. Offer Retry immediately. A later `error-details`
observation can refine the advice for the same failure.

For example, the [starter controls](../../examples/hello-roku/src/transport.ts)
suggest checking the server address and clip path for `http`. The
[error fields](../../src/media/videoErrorDetails.ts) keep a bounded
category and numeric codes. Avoid printing media URLs, headers or raw
diagnostics. Test [the local clip](../examples.md#play-a-local-clip)
on a real device. Browser samples cannot validate decoding.
