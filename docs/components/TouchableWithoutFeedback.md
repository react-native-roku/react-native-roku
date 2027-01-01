# TouchableWithoutFeedback

[Component reference](README.md) · [Source](../../src/react-native/touchables.ts) · [Tests](../../src/react-native/touchables.test.ts)

Use this wrapper when the existing artwork already indicates focus.
Move the remote to the tile to expose its cue, then Select to toggle it.

```tsx
import { useState } from "react";
import { Text, TouchableWithoutFeedback, View } from "react-native";

export default function Bookmark() {
  const [focused, setFocused] = useState(false);
  const [saved, setSaved] = useState(false);
  return (
    <TouchableWithoutFeedback
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onPress={() => setSaved(!saved)}
    >
      <View style={{ padding: 16, backgroundColor: focused ? "#ffe080" : "#eeeeee" }}>
        <Text style={{ color: "black" }}>{saved ? "Remove bookmark" : "Bookmark"}</Text>
      </View>
    </TouchableWithoutFeedback>
  );
}
```

## Roku limits

Pass exactly one element. A direct `View` child becomes the press target.
Other elements get a surrounding `Pressable`. The child keeps its own
style and ref. This wrapper supplies no default visual feedback.

## Troubleshooting

A long-press handler alone does not make this wrapper focusable. Supply
`onPress`, leave `focusable` enabled and check `disabled`. If adding a
custom child changes the layout, try a direct `View` child.
