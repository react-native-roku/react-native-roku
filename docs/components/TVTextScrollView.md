# TVTextScrollView

[Component reference](README.md) · [Source](../../src/react-native/tvTextScrollView.ts) · [Tests](../../src/react-native/tvTextScrollView.test.ts)

Give a long description one focus stop. Press Down until the last credit
is visible, then press Down again to reach the action below.

```tsx
import { useState } from "react";
import { Button, Text, TVTextScrollView, View } from "react-native";

export default function Credits() {
  const [open, setOpen] = useState(true);
  return (
    <View style={{ backgroundColor: "#202938" }}>
      {open && (
        <TVTextScrollView hasTVPreferredFocus pageSize={120} style={{ height: 240 }}>
          {Array.from({ length: 24 }, (_, i) => (
            <Text key={i} style={{ color: "white", height: 40 }}>
              Production team {i + 1}
            </Text>
          ))}
        </TVTextScrollView>
      )}
      <Button title={open ? "Hide credits" : "Show credits"} onPress={() => setOpen(!open)} />
    </View>
  );
}
```

## Roku limits

With focus on the outer press target, Up and Down scroll vertically.
With `horizontal` use Left and Right. The default step is half the
viewport. A positive `pageSize` sets the distance. When the next step
would leave the offset unchanged the key is available for navigation.
Select has no built-in page action. `scrollDuration` and the two
`snapToStart` and `snapToEnd` flags do not change this behavior.

## Troubleshooting

If a key goes directly to the next control, check focus on the wrapper,
`scrollEnabled` and whether the content actually overflows. Put interactive
buttons outside the text panel. A child holding focus does not page the
wrapper.
