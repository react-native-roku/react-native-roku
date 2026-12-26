# TouchableNativeFeedback

[Component reference](README.md) · [Source](../../src/react-native/platformOnly.ts) · [Tests](../../src/react-native/platformOnly.test.ts)

A shared Android button can keep its ripple descriptor. On Roku, check
the brightness of the focused label and the state after Select.

```tsx
import { useState } from "react";
import { Text, TouchableNativeFeedback } from "react-native";

export default function RepeatMode() {
  const [repeat, setRepeat] = useState(false);
  return (
    <TouchableNativeFeedback
      background={TouchableNativeFeedback.Ripple("#ffffff", false)}
      onPress={() => setRepeat(!repeat)}
    >
      <Text>{repeat ? "Repeat on" : "Repeat off"}</Text>
    </TouchableNativeFeedback>
  );
}
```

## Roku limits

The Roku implementation drops `background` and `useForeground` and passes
the remaining props to [TouchableOpacity](TouchableOpacity.md).
`Ripple` and the selectable background helpers return descriptors.
`canUseNativeForeground()` returns false.

## Troubleshooting

A development warning with `C32_PLATFORM_API` is expected. If dimming
makes the selected action hard to read, choose a [Pressable](Pressable.md)
with an explicit high-contrast focus state for the Roku screen.
