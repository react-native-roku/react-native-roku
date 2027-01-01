# AppState

[Component reference](README.md) · [Source](../../src/react-native/environment.ts) · [Tests](../../src/react-native/appState.focusEvents.test.ts)

Keep the current episode title and navigation available even if artwork
has to go. This screen hides its cover when the app leaves the foreground.
After a memory warning it waits for the viewer to request the cover again.

```tsx
import { useEffect, useState } from "react";
import { AppState, Button, Image, Text, View } from "react-native";
import cover from "./catalog-cover.png";

export default function Episode() {
  const [state, setState] = useState(() => AppState.currentState);
  const [artwork, showArtwork] = useState(true);
  useEffect(() => {
    const changes = AppState.addEventListener("change", setState);
    const memory = AppState.addEventListener("memoryWarning", () => showArtwork(false));
    setState(AppState.currentState);
    return () => {
      changes.remove();
      memory.remove();
    };
  }, []);
  return (
    <View style={{ padding: 48, backgroundColor: "#122336" }}>
      <Text style={{ color: "white", fontSize: 36 }}>Across the ridge</Text>
      <View style={{ width: 480, height: 240 }}>
        {state === "active" && artwork ? (
          <Image source={cover} style={{ width: 480, height: 240 }} />
        ) : null}
      </View>
      <Button
        title={artwork ? "Hide cover" : "Show cover"}
        onPress={() => showArtwork((visible) => !visible)}
      />
    </View>
  );
}
```

## Roku limits

- `currentState` can be `null`. Read it in a mounted screen. The
  `change` listener receives `active`, `inactive` or `background` when
  the host reports a change. It does not replay the current state.
- The [SDK host](../../src/scene/createRokuHost.ts) publishes `background`
  on suspend and `active` on resume. An [app focus report](../../native/components/RNRDeviceFactsTask.brs)
  can also set the state to `inactive` or `active`. AppState `focus` and
  `blur` require an observed app focus change. Moving between cards
  uses [Pressable](Pressable.md) focus events.
- `memoryWarning` carries no useful payload. Removing an image from the
  tree does not tell you how much memory the device reclaimed.

## Troubleshooting

If a screen keeps working after a navigation push, check whether the
navigator kept it mounted. The app can stay active behind another screen
in the same channel. Use the navigator's screen state for that case.
If one event runs the same handler several times, check that each
subscription is removed when its owner unmounts.
