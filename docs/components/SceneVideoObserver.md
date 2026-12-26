# SceneVideoObserver

[Component reference](README.md) · [Source](../../src/media/SceneVideoObserver.ts) · [Tests](../../src/media/SceneVideoObserver.test.ts)

Use an observer when a child component owns the video. This wrapper
shows the reported state without requiring a ref to that child. Mount
one wrapper per source and give it a fresh key when changing programs.

```tsx
import { useState, type ReactNode } from "react";
import { Text, View } from "react-native";
import { SceneVideoObserver } from "react-native-roku/primitives";

export default function VideoStatus({ children }: { children: ReactNode }) {
  const [state, setState] = useState("Waiting for video");
  return (
    <View>
      <SceneVideoObserver onObservation={({ snapshot }) => setState(snapshot.state)}>
        {children}
      </SceneVideoObserver>
      <Text>{state}</Text>
    </View>
  );
}
```

## Roku limits

The observer uses context. It draws no controls. A participating
[SceneGraphVideo](SceneGraphVideo.md) sends the raw observation to the
scope before its own handler. The one-shot `onLoad` follows the view’s
handler when the video reports playing, paused or a frame. Its optional
`startPosition` is the requested start in seconds.

`hasActiveSource()` checks that exactly one source is attached. It
does not establish playback. `getDownloadedTimeRanges()` can return
`undefined` until [segment evidence](../../src/media/downloadedVideoRanges.ts)
is available.

## Troubleshooting

For `C30_VIDEO_SCOPE`, check for a second video still mounted beneath
the same observer. While the scope is ambiguous it withholds callbacks.
If a dependency bypasses the renderer’s video component, wrapping it
alone cannot create native observations.
