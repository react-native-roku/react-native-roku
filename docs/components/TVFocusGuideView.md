# TVFocusGuideView

[Component reference](README.md) · [Source](../../src/react-native/tvFocusGuide.ts) · [Tests](../../src/react-native/tvFocusGuide.test.ts)

Group controls when the viewer expects to return to the same item after
leaving a row. Move right to French, move up to the heading button, then
down again. Compare the highlight with and without `autoFocus`.

```tsx
import { useState } from "react";
import { Button, Text, TVFocusGuideView, View } from "react-native";

export default function Languages() {
  const [track, setTrack] = useState("Default");
  return (
    <View style={{ backgroundColor: "#172031", padding: 24 }}>
      <Button title="Use default" onPress={() => setTrack("Default")} />
      <TVFocusGuideView autoFocus style={{ flexDirection: "row", marginTop: 16 }}>
        <Button title="English" onPress={() => setTrack("English")} />
        <Button title="French" onPress={() => setTrack("French")} />
      </TVFocusGuideView>
      <Text style={{ color: "white" }}>Selected track: {track}</Text>
    </View>
  );
}
```

## Roku limits

- On directional entry, the first eligible `destinations` target takes
  priority over the remembered child. Supply mounted handles, refs or
  numbers returned by `findNodeHandle`. The guide ref’s `setDestinations`
  overrides the prop for that instance, even for an empty array.
- `autoFocus` remembers focus within a mounted guide. Selection is
  separate. The example changes the selected track only on Select.
- `trapFocusLeft`, `trapFocusRight`, `trapFocusUp` and `trapFocusDown`
  constrain directional navigation. Leave a way out. `enabled={false}`
  hides the entire subtree. The tvOS `safePadding` prop is ignored.
- Remote keys do not synthesize pointer, touch or accessibility actions.
  Those callbacks require a host with a `viewInput` port.

## Troubleshooting

If focus enters the nearest item, check whether the guide remounted or
the remembered item disappeared. Check explicit `nextFocus*` links and
the guide’s layout. An empty guide needs an area and a reachable target.
See [directional selection](../../src/react-native/root/focusRequests.ts).
