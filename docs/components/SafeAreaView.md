# SafeAreaView

[Component reference](README.md) · [Source](../../src/react-native/index.ts) · [Tests](../../src/react-native/controlPropReview.test.ts)

Inset a title and action together. Choose spacing for the screen design
and check it on the target TV.

```tsx
import { Button, SafeAreaView, Text } from "react-native";

export default function Welcome({ start }: { start: () => void }) {
  return (
    <SafeAreaView style={{ flex: 1, padding: 48, backgroundColor: "#142235" }}>
      <Text style={{ color: "white" }}>Choose a profile to continue</Text>
      <Button title="Choose profile" onPress={start} />
    </SafeAreaView>
  );
}
```

## Roku limits

The `react-native` export is an alias of [View](View.md). It adds no
automatic insets and uses the view’s own padding and focus props.
The third-party safe area context has its own provider.

## Troubleshooting

If content touches the screen edge, inspect the outer view’s padding.
If an inset hook reports a missing provider, check which package you
imported. Wrapping the screen in this alias does not create that context.
