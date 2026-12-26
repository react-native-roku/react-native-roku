# TouchableHighlight

[Component reference](README.md) · [Source](../../src/react-native/touchables.ts) · [Tests](../../src/react-native/touchables.test.ts)

Use the underlay to show where Select will act. In this example the
viewer can highlight a filter without applying it.

```tsx
import { useState } from "react";
import { Text, TouchableHighlight, View } from "react-native";

export default function Filter() {
  const [onlyNew, setOnlyNew] = useState(false);
  return (
    <View style={{ backgroundColor: "#182236" }}>
      <TouchableHighlight underlayColor="#2456ad" onPress={() => setOnlyNew(!onlyNew)}>
        <Text style={{ padding: 18, color: "white" }}>{onlyNew ? "Show all" : "Show new"}</Text>
      </TouchableHighlight>
    </View>
  );
}
```

## Roku limits

Pass exactly one element. While focused the wrapper uses `underlayColor`
(default black) and clones the child with `activeOpacity` (default 0.85).
At least one of `onPress`, `onPressIn`, `onPressOut` or `onLongPress` must
be present for the underlay to appear. `onShowUnderlay` and `onHideUnderlay`
follow focus and blur.

## Troubleshooting

A child with an opaque background can obscure the underlay. Keep its
background transparent and make sure a custom child forwards `style`.
Wrap sibling labels in a single `View` to avoid a `Children.only` error.
