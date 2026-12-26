# findNodeHandle

[Component reference](README.md) · [Source](../../src/react-native/nativeViewHandle.ts) · [Tests](../../src/react-native/nativeViewHandle.test.ts)

Offer a shortcut back to a play action from a longer menu. A tag is a
number used to request focus. The play button changes color only when it
actually receives focus. Select on the shortcut should never start playback.

```tsx
import { useRef } from "react";
import { AccessibilityInfo, Button, Pressable, Text, View, findNodeHandle } from "react-native";
import type { NativeViewHandle } from "react-native";

export default function Actions({ start }: { start: () => void }) {
  const play = useRef<NativeViewHandle>(null);
  const focusPlay = () => {
    const tag = findNodeHandle(play.current);
    if (tag !== null) AccessibilityInfo.setAccessibilityFocus(tag);
  };
  return (
    <View style={{ padding: 48, backgroundColor: "#122336" }}>
      <Pressable
        ref={play}
        nativeID="play"
        accessibilityRole="button"
        accessibilityLabel="Play Across the ridge"
        onPress={start}
        style={({ focused }) => ({
          padding: 20,
          backgroundColor: focused ? "#3258ac" : "#303742",
        })}
      >
        <Text style={{ fontSize: 32, color: "white" }}>Play</Text>
      </Pressable>
      <Button title="Jump to Play" onPress={focusPlay} />
    </View>
  );
}
```

## Roku limits

- Read the ref when the viewer chooses the shortcut. A retired handle
  cannot select a replacement with the same `nativeID`. Passing a positive
  safe integer to `findNodeHandle` returns that integer without checking
  whether a mounted view still owns it.
- `AccessibilityInfo.sendAccessibilityEvent(handle, "focus")` can request
  the same focus move from a current handle. Other event types do
  nothing by default (`C25_ACCESSIBILITY_EVENT`). The request does not
  move a separate screen reader cursor.
- A focus request still needs an eligible target. Hidden ancestors,
  accessibility hiding and an active modal can block it. A
  [TextInput](TextInput.md) accessibility request does not call its
  editing `focus()` or open the keyboard.

## Troubleshooting

If the tag is present but focus stays put, check that the target is
mounted, visible and focusable. Observe `onFocus` on the intended
[Pressable](Pressable.md) instead of marking it focused in the shortcut
handler. For a dialog, check [dismissal and focus return](Modal.md)
before adding an explicit request.
