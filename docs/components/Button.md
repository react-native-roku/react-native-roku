# Button

[Component reference](README.md) · [Source](../../src/react-native/button.ts) · [Tests](../../src/react-native/button.test.ts)

Use `Button` for a short action where a filled button and focus ring fit.
In this session-only queue the first Select disables the action. A second
button lets the viewer undo it.

```tsx
import { useState } from "react";
import { Button, View } from "react-native";

export default function QueueActions() {
  const [queued, setQueued] = useState(false);
  return (
    <View style={{ padding: 20, backgroundColor: "#182236" }}>
      <Button title="Add to queue" disabled={queued} onPress={() => setQueued(true)} />
      <Button title="Remove" disabled={!queued} onPress={() => setQueued(false)} />
    </View>
  );
}
```

## Roku limits

- `title` must be a string. A different value raises `C03_BUTTON_TITLE`.
  For an icon or multiline layout use [Pressable](Pressable.md).
- `color` changes the enabled background. The title is white when enabled
  and the disabled colors are fixed. A three-point border reserves space
  for the white focus ring. `touchSoundDisabled` has no effect.
- The explicit `disabled` value takes precedence over `aria-disabled`,
  then `accessibilityState.disabled`. Disabled buttons cannot activate.

## Troubleshooting

If a button appears to have no highlight, try it on a dark surface and
check its disabled state. For a custom ring or a larger label, style a
`Pressable` and its `Text` child. Put spacing around `Button` on a
parent `View`.
