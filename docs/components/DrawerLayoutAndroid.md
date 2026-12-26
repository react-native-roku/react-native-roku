# DrawerLayoutAndroid

[Component reference](README.md) · [Source](../../src/react-native/platformOnly.ts) · [Tests](../../src/react-native/platformOnly.test.ts)

Make the navigation rail explicit on a TV. A shared Android wrapper
can surround it, but the rail itself belongs in the regular layout.

```tsx
import { useState } from "react";
import { Button, DrawerLayoutAndroid, Text, View } from "react-native";

export default function ChannelMenu() {
  const [screen, setScreen] = useState("Guide");
  return (
    <DrawerLayoutAndroid>
      <View style={{ flexDirection: "row" }}>
        <View style={{ width: 240, backgroundColor: "#162036" }}>
          <Button title="Guide" onPress={() => setScreen("Guide")} />
          <Button title="Favorites" onPress={() => setScreen("Favorites")} />
        </View>
        <Text style={{ padding: 24 }}>{screen}</Text>
      </View>
    </DrawerLayoutAndroid>
  );
}
```

## Roku limits

The wrapper renders a plain [View](View.md) with its children and style.
There is no Android drawer, edge gesture or drawer opening method.
Expect a development warning with `C32_PLATFORM_API`.

## Troubleshooting

If the menu is missing, check whether an Android-only callback is
responsible for creating it. Put real focusable controls in the tree.
For a temporary menu with Back handling, use [Modal](Modal.md).
