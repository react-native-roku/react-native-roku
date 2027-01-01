# experimental_LayoutConformance

[Component reference](README.md) · [Source](../../src/react-native/refreshControl.ts) · [Tests](../../src/react-native/refreshControl.test.ts)

A shared screen might select a layout mode around a title and a
remote action. Use a capitalized import in JSX. Try both modes with
a long title to see where the real width constraint comes from.

```tsx
import { Button, Text, View, experimental_LayoutConformance as Layout } from "react-native";

export default function Preview({ play }: { play: () => void }) {
  return (
    <Layout mode="strict">
      <View style={{ width: 440, padding: 24 }}>
        <Text numberOfLines={1}>Take a tour of the northern coastline</Text>
        <Button title="Watch preview" onPress={play} />
      </View>
    </Layout>
  );
}
```

## Roku limits

The component returns its children unchanged for `"strict"`,
`"compatibility"` and an omitted mode. There is one layout
implementation. The wrapper creates no new frame or focus target.

## Troubleshooting

If changing the mode does not fix a clipped title, check the width
and padding on [View](View.md) and the line limit on [Text](Text.md).
Attach layout measurements to the view.
