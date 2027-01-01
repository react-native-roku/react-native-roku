# Switch

[Component reference](README.md) · [Source](../../src/react-native/switch.ts) · [Tests](../../src/react-native/switch.test.ts)

Show the current setting in words beside the switch. The example keeps
the preference in this screen’s state.

```tsx
import { useState } from "react";
import { Switch, Text, View } from "react-native";

export default function AutoPlay() {
  const [enabled, setEnabled] = useState(false);
  return (
    <View style={{ padding: 24, backgroundColor: "#192638" }}>
      <Text style={{ color: "white" }}>{enabled ? "Autoplay on" : "Autoplay off"}</Text>
      <Switch accessibilityLabel="Autoplay" value={enabled} onValueChange={setEnabled} />
    </View>
  );
}
```

## Roku limits

Select calls `onChange` with `nativeEvent.value` before `onValueChange`
with the new boolean. Only `value={true}` displays the on state. The
square-cornered track is 64 × 32 and the thumb is 28 × 28. `style`
affects the wrapper. Use `thumbColor` and `trackColor` to change the
control itself. The focused border is white.

## Troubleshooting

If Select fires twice in your logic, avoid toggling state in both
callbacks. If the switch never changes, feed the new value back through
`value`. Check `disabled`, `aria-disabled` and `accessibilityState.disabled`
if the remote skips it.

If a migrated settings row lost its label or colors, put the label in a
sibling `Text`. The switch ignores its children. Replace `onTintColor`
and `tintColor` with `trackColor={{ true: "#15705a", false: "#50586a" }}`
and use `thumbColor` for the thumb. `ios_backgroundColor` supplies the
off color only when `trackColor.false` is missing.
