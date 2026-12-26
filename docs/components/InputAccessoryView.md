# InputAccessoryView

[Component reference](README.md) · [Source](../../src/react-native/platformOnly.ts) · [Tests](../../src/react-native/platformOnly.test.ts)

Keep the clear action in the form so it remains reachable after the
keyboard closes. The shared accessory below draws nothing on Roku.

```tsx
import { useState } from "react";
import { Button, InputAccessoryView, Text, TextInput, View } from "react-native";

export default function SearchField() {
  const [text, setText] = useState("");
  return (
    <View style={{ padding: 24 }}>
      <TextInput value={text} onChangeText={setText} placeholder="Search" />
      <InputAccessoryView nativeID="hint">
        <Text>Enter a title</Text>
      </InputAccessoryView>
      <Button title="Clear search" onPress={() => setText("")} />
    </View>
  );
}
```

## Roku limits

The component returns `null`, including when it has children or a
`nativeID`. It issues a development warning with `C32_PLATFORM_API`.
The Roku keyboard dialog has no accessory slot.

## Troubleshooting

If a required hint or submit button disappears, render it beside the
[TextInput](TextInput.md). For a submit action within the keyboard flow
use the field’s `onSubmitEditing`.
