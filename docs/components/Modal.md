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
clipping. The default background is white. `style.backgroundColor` can
change it, `backdropColor` takes precedence and `transparent` wins over
both. A transparent portal still owns Back.

Use `animationType` of `none` (default), `fade` or `slide`. The legacy
`animated` flag doesn't select a transition. An unknown animation name
from JavaScript falls back to `none` with `C03_MODAL_ANIMATION` by default.
Fade and slide use 300 ms timing. `onShow` runs after opening completes.
If you reopen while closing, the interrupted close doesn't call `onDismiss`.

The modal remembers the focused control when presented. After dismissal
it can request that target again if still present. It leaves a pending
focus request or focus already moved outside the dialog alone.

## Troubleshooting

If Back seems trapped, check `onRequestClose` on the topmost modal.
The portal consumes Back even when you omit the callback. A closing
portal keeps handling Back through the transition. Use `setOpen(false)`
as above so another close request can't toggle the dialog open again.

`C07_MODAL_CALLBACK` is one development warning shared by `onShow`,
`onRequestClose` and `onDismiss`. Check each for a throw or rejected
promise. Update `visible` before starting optional work such as logging.
The portal won't dismiss itself if that work fails.

Keep a reachable close control inside the portal and the opener mounted
behind it. When testing focus return, check for a fresh focus event
after the close animation. If you want a different target, request
focus in `onDismiss` before awaiting anything. The return check follows
that call without waiting for a promise.
