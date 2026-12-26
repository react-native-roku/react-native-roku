# Modal

[Component reference](README.md) · [Source](../../src/react-native/modal.tsx) · [Tests](../../src/react-native/modal.focusReturn.test.ts)

Open a program summary, then close it once with Select and once with
Back. Check that the original button receives focus again.

```tsx
import { useState } from "react";
import { Button, Modal, Text, View } from "react-native";

export default function ProgramInfo() {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <View style={{ padding: 24, backgroundColor: "#1b2334" }}>
      <Button title="Program info" onPress={() => setOpen(true)} />
      <Modal visible={open} onRequestClose={close} backdropColor="#172033" animationType="fade">
        <Text style={{ color: "white" }}>Night Sky · 42 minutes</Text>
        <Button title="Close" hasTVPreferredFocus onPress={close} />
      </Modal>
    </View>
  );
}
```

## Roku limits

The portal defaults to visible and fills the viewport outside parent
clipping. `transparent` overrides `backdropColor`. An active modal
handles Back and calls `onRequestClose`. The application changes
`visible`. Use `animationType` of `none`, `fade` or `slide`. The animated
paths use 300 ms timing and can keep the closing portal mounted.

The modal remembers the focused control when presented. After dismissal
it can request that target again if still present. It leaves a pending
focus request or focus already moved outside the dialog alone.

## Troubleshooting

If Back seems trapped, ensure the handler actually sets `visible` to
false. Keep a reachable close control inside the portal and the opener
mounted behind it. When testing focus return, check for a fresh focus
event after the close animation.
