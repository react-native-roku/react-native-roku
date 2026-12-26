# Pressable

[Component reference](README.md) · [Source](../../src/react-native/primitives.ts) · [Tests](../../src/react-native/touchables.test.ts)

Use `Pressable` for a card or action with a visible focus state. Give a
short Select and a hold different jobs. Here a tap marks a show to watch
and a hold brings up its running time.

```tsx
import { useState } from "react";
import { Pressable, Text, View } from "react-native";

export default function ShowCard() {
  const [message, setMessage] = useState("Select to save. Hold for details.");
  return (
    <View>
      <Pressable
        hasTVPreferredFocus
        onPress={() => setMessage("Saved for this session")}
        onLongPress={() => setMessage("Documentary · 42 minutes")}
        style={({ focused }) => ({
          padding: 20,
          backgroundColor: focused ? "#2456ad" : "#202938",
        })}
      >
        {({ pressed }) => <Text style={{ color: "white" }}>{pressed ? "…" : "Night Sky"}</Text>}
      </Pressable>
      <Text>{message}</Text>
    </View>
  );
}
```

## Roku limits

- `focused` tracks the remote target. `pressed` tracks Select being down.
  Releasing Select on the same eligible target normally calls `onPressOut`
  then `onPress`. A fired `onLongPress` consumes that activation. The
  [input code](../../src/react-native/NativeInput.ts) uses a default
  `delayLongPress` of 500 ms.
- `disabled` or `focusable={false}` removes the target from navigation.
  `hasTVPreferredFocus` requests focus. Observe `onFocus` to tell when
  it arrived. Use a stable `nativeID` if assigning one.
- Keep style callbacks pure. The renderer can call them to prepare both
  resting and focused styles before a move. See [fast focus](../tv-focus-performance.md).

## Troubleshooting

If the highlight moves but Select does nothing, check that the same card
stays mounted, visible and enabled between key down and release. Opening
a modal or moving focus in `onPressIn` can prevent activation. For a
single action use `onPress`. Try a tap and a hold separately and watch
the message after release.
