# unstable_VirtualView

[Component reference](README.md) · [Source](../../src/react-native/platformOnly.ts) · [Tests](../../src/react-native/platformOnly.test.ts)

Keep a short group of related controls together when porting
a shared component. Supply the selected language from the parent.

```tsx
import { Button, Text, unstable_VirtualView as Group } from "react-native";

type Props = { language: string; change: () => void };

export default function AudioMenu({ language, change }: Props) {
  return (
    <Group style={{ width: 400, padding: 16 }}>
      <Text>Audio language</Text>
      <Text>{language}</Text>
      <Button title="Choose language" onPress={change} />
    </Group>
  );
}
```

## Roku limits

Roku draws the children in a [View](View.md) with
`flexDirection: "column"` followed by your style. The fallback
accepts `style` and `children`. It issues `C32_PLATFORM_API` in
development. There is no visibility or recycling protocol.

## Troubleshooting

If content extends off screen, add a bounded [ScrollView](ScrollView.md)
for a short panel. For a long collection use [FlatList](FlatList.md).
`unstable_createVirtualCollectionView` throws on Roku.
