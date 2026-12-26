# SceneGraphVideo

[Component reference](README.md) · [Source](../../src/media/SceneGraphVideo.ts) · [Tests](../../src/media/SceneGraphVideo.test.ts)

Pass the URI of a reachable MP4 clip. Keep the time unknown until the
first sample. A new clip gets fresh state by rendering `Clip` with
`key={uri}` in the parent.

```tsx
import { useRef, useState } from "react";
import { Button, Text, View } from "react-native";
import {
  SceneGraphVideo,
  videoSourceError,
  type SceneGraphVideoRef,
  type VideoSnapshot,
} from "react-native-roku/primitives";

export default function Clip({ uri }: { uri: string }) {
  const video = useRef<SceneGraphVideoRef>(null);
  const [attempt, setAttempt] = useState(0);
  const [sample, setSample] = useState<VideoSnapshot>();
  const [failed, setFailed] = useState(false);
  const [paused, setPaused] = useState(false);
  const source = { uri, format: "mp4" } as const;
  if (videoSourceError(source)) return <Text>Check the clip address</Text>;
  const error = failed || sample?.state === "error";
  const ended = sample?.state === "finished" || sample?.state === "stopped";
  const clock = sample?.position === undefined ? "" : " · " + Math.floor(sample.position) + " s";
  const status = (sample?.state ?? "Waiting for a sample") + clock;
  function press() {
    if (error || ended) {
      setSample(undefined);
      setFailed(false);
      setPaused(false);
      setAttempt((value) => value + 1);
      return;
    }
    const player = video.current;
    if (!player) return;
    try {
      if (paused) player.resume();
      else player.pause();
      setPaused(!paused);
    } catch {
      setFailed(true);
    }
  }
  return (
    <View>
      <SceneGraphVideo
        key={attempt}
        ref={video}
        source={source}
        style={{ width: 960, height: 540 }}
        onError={() => setFailed(true)}
        onObservation={({ snapshot }) => setSample(snapshot)}
      />
      <Text>{failed ? "Video command failed" : status}</Text>
      <Button
        title={error ? "Retry" : ended ? "Replay" : paused ? "Resume" : "Pause"}
        onPress={press}
      />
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
- The button calls `pause()` or `resume()` directly. The handler catches
  a synchronous refusal. `onError` covers deferred failures. Retry
  remounts the video and clears the previous clock. For Play/Pause on
  the remote, see the [streaming starter](../../examples/hello-roku/src/Stream.tsx).
- Initial playback and changes to the `paused` prop submit commands in
  a React effect. A synchronous failure there can throw before `onError`.
  The button's handler only catches commands it issues itself.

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

On a [custom preview page](../getting-started.md#custom-browser-controls-and-services),
`injectPreviewVideoSample(scene, "paused")` sends a single sample to
the first video node. It returns `undefined` if none exists. Otherwise
it returns the numeric `seek` field or 1 second when that field is
absent. The default duration is 30 seconds. Repeating the call with
`"playing"` does not advance a clock. Use it to check the UI for one
state at a time.
