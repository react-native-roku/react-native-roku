# TouchableOpacity

[Component reference](README.md) · [Source](../../src/react-native/touchables.ts) · [Tests](../../src/react-native/touchables.test.ts)

Give a row of channel presets immediate feedback. Select changes the
tuned channel. Moving the highlight alone leaves the choice intact.

```tsx
import { useState } from "react";
import { Text, TouchableOpacity, View } from "react-native";

export default function Presets() {
  const [channel, setChannel] = useState("News");
  return (
    <View>
      <Text>Now tuned to {channel}</Text>
      {["News", "Music", "Sports"].map((name) => (
        <TouchableOpacity key={name} activeOpacity={0.6} onPress={() => setChannel(name)}>
          <Text style={{ padding: 16 }}>{name}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}
```

## Roku limits

The wrapper sets `opacity` to `activeOpacity` while focused, including
during a Select hold. The default is 0.2. The change is immediate. The
focused value overrides the resting style’s opacity. A disabled control
uses its resting style. Select and long press use [Pressable](Pressable.md).

## Troubleshooting

If text fades too far, raise `activeOpacity`. If focus disappears entirely,
check that the focused and resting opacity differ. For a bright ring or a
color change, use a `Pressable` style callback.
