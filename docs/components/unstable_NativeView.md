# unstable_NativeView

[Component reference](README.md) · [Source](../../src/react-native/platformOnly.ts) · [Tests](../../src/react-native/platformOnly.test.ts)

If a shared control already imports this name, keep the layout on
the container and activation on its button. For new screens import
[View](View.md) directly.

```tsx
import { Button, Text, unstable_NativeView as Container } from "react-native";

export default function NetworkNotice({ retry }: { retry: () => void }) {
  return (
    <Container style={{ width: 560, padding: 24, backgroundColor: "#192238" }}>
      <Text style={{ color: "white" }}>Unable to load programs</Text>
      <Button title="Try again" onPress={retry} />
    </Container>
  );
}
```

## Roku limits

The export is identical to `View`. It uses the same layout, clipping,
style and ref behavior. Importing it does not expose a SceneGraph node
or add native commands.

## Troubleshooting

If the notice appears but Select does nothing, verify focus on the
[Button](Button.md). For an entire actionable card, replace the
container with [Pressable](Pressable.md) and give it a focused style.
