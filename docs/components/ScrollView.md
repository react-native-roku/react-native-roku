# ScrollView

[Component reference](README.md) · [Source](../../src/react-native/scrollView.ts) · [Tests](../../src/react-native/scrollView.focusReveal.test.ts)

Use a short scrollable settings panel when every control can stay mounted.
Move down until a button leaves the original viewport and check the
scroll position when moving back up.

```tsx
import { useState } from "react";
import { Button, ScrollView, Text, View } from "react-native";

export default function SleepTimer() {
  const [minutes, setMinutes] = useState(0);
  return (
    <View>
      <Text>{minutes ? minutes + " minutes" : "Off"}</Text>
      <ScrollView style={{ height: 160 }} contentContainerStyle={{ backgroundColor: "#152236" }}>
        {[0, 15, 30, 45, 60, 90].map((value) => (
          <Button
            key={value}
            title={value ? String(value) : "Off"}
            onPress={() => setMinutes(value)}
          />
        ))}
      </ScrollView>
    </View>
  );
}
```

## Roku limits

A plain scroll view keeps its children mounted. Use [FlatList](FlatList.md)
for long collections. The ordinary focus reveal moves just enough to
show the descendant. `scrollEnabled={false}` disables that reveal.
`horizontal` changes the axis and the content direction.

To center equal-width cards on focus, set `snapToInterval` to the card
stride and `snapToAlignment="center"`. For uneven stops, `snapToOffsets`
takes precedence when it has a finite entry. The renderer picks the
nearest stop, then limits the result to keep the focused target in view.
An inset reduces the usable space for that calculation. It does not add
scrollable content at either end. See the [worked shelf and list](../../examples/focus-scroll).

The ref’s `scrollTo({ y, animated: false })` and `scrollToEnd` move content.
Requests wait for viewport and content measurements. Offsets are limited
to the available range. `onScroll` reports `contentOffset`, `contentSize`
and `layoutMeasurement` inside `nativeEvent`.

## Troubleshooting

Check that `style` bounds the viewport and `contentContainerStyle` styles
the inner content. If a text-only panel has no remote target, use
[TVTextScrollView](TVTextScrollView.md). For refresh, provide a button.
The remote cannot perform a pull gesture.

If a manual scroll seems to override automatic reveal, check for a
`scrollTo` call in a focus handler or a call to `preventDefault()` on the
focus event. Both can suppress the default move for that event.
