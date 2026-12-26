# unstable_VirtualRow

[Component reference](README.md) · [Source](../../src/react-native/platformOnly.ts) · [Tests](../../src/react-native/platformOnly.test.ts)

Keep two remote actions next to each other on a detail screen. Give
each action its own width so the focused button stays in place.

```tsx
import { Button, View, unstable_VirtualRow as Row } from "react-native";

type Props = { resume: () => void; restart: () => void };

export default function ContinueWatching({ resume, restart }: Props) {
  return (
    <Row style={{ padding: 12 }}>
      <View style={{ width: 240 }}>
        <Button title="Resume" onPress={resume} />
      </View>
      <View style={{ width: 240 }}>
        <Button title="Start over" onPress={restart} />
      </View>
    </Row>
  );
}
```

## Roku limits

This fallback sets `flexDirection: "row"` on [View](View.md).
Your style comes last. All children mount and the wrapper supplies
no scroll methods. Expect `C32_PLATFORM_API` in development.

## Troubleshooting

For an off-screen button, check the total width including padding.
Use a horizontal [FlatList](FlatList.md) for a shelf that needs a
window. Keep a ref to the list or scroll view for commands.
`unstable_getScrollParent` returns `null`.
