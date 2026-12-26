# BackHandler

[Component reference](README.md) · [Source](../../src/react-native/environment.ts) · [Tests](../../src/react-native/NativeInput.backLifetime.test.ts)

Keep a Back handler only while the panel is active. Either Select
on Close or Back should return to the button that opened the guide.

```tsx
import { useEffect, useState } from "react";
import { BackHandler, Button, Text, View } from "react-native";

export default function Guide() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      setOpen(false);
      return true;
    });
    return () => subscription.remove();
  }, [open]);
  if (!open) return <Button title="Tonight’s guide" onPress={() => setOpen(true)} />;
  return (
    <View>
      <Text>Tonight · News at seven</Text>
      <Button title="Close" onPress={() => setOpen(false)} />
    </View>
  );
}
```

## Roku limits

The [input dispatcher](../../src/react-native/NativeInput.ts) delivers
Back key down to remote observers first. If still unhandled, Back
handlers run newest first. Return `true` synchronously to consume
the key. A promise that resolves to true is too late.

The [SDK host](../../src/scene/createRokuHost.ts) requests exit on
unhandled Back down. `BackHandler.exitApp()` needs host support.
The browser preview cannot prove a device exit.

## Troubleshooting

If Back skips a screen, check that its subscription is still active
and returns true. If it stops working after navigation, remove listeners
from covered screens. For a [Modal](Modal.md) use `onRequestClose`.
For a [stack](../getting-started.md#react-navigation) check that the
navigator is receiving Back before adding another handler.
