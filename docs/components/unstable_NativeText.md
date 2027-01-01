# unstable_NativeText

[Component reference](README.md) · [Source](../../src/react-native/platformOnly.ts) · [Tests](../../src/react-native/platformOnly.test.ts)

A shared program guide may render the channel name and the current
show as separate labels. Keep the channel visible when a long title
is shortened.

```tsx
import { View, unstable_NativeText as Label } from "react-native";

export default function NowPlaying({ title }: { title: string }) {
  return (
    <View style={{ width: 380 }}>
      <Label style={{ fontWeight: "700" }}>Channel 12</Label>
      <Label numberOfLines={1} ellipsizeMode="tail">
        {title}
      </Label>
    </View>
  );
}
```

## Roku limits

This is [Text](Text.md). The alias does not force a particular native
font or drawing path. It follows the same [text fidelity](../getting-started.md#text-fidelity)
settings. Nested labels share a paragraph.

## Troubleshooting

If a library expects separate focus targets within a line, check for
`C07_TEXT_PRESS`. Put each action in its own top-level control.
For unexpected wrapping, compare the label’s measured width with its
parent and check the packaged font.
