# Keyboard

[Component reference](README.md) · [Source](../../src/react-native/keyboard.ts) · [Tests](../../src/react-native/keyboard.test.ts)

Check a TV search screen by submitting a title, then opening the editor
again and cancelling. Only a submission should change the search. The
counter helps check whether the host reports dialog closure on both paths.

```tsx
import { useEffect, useState } from "react";
import { Keyboard, Text, TextInput, View } from "react-native";

export default function TitleSearch() {
  const [title, setTitle] = useState("");
  const [closes, setCloses] = useState(0);
  useEffect(() => {
    const subscription = Keyboard.addListener("keyboardDidHide", () => {
      setCloses((count) => count + 1);
    });
    return () => subscription.remove();
  }, []);
  return (
    <View style={{ backgroundColor: "#162032", padding: 48 }}>
      <TextInput
        autoFocus
        accessibilityLabel="Find a title"
        placeholder="Select to search"
        onSubmitEditing={({ nativeEvent }) => setTitle(nativeEvent.text.trim())}
        style={{ backgroundColor: "white", color: "black", fontSize: 32, padding: 16 }}
      />
      <Text style={{ color: "white", fontSize: 28 }}>
        {title ? "Last search: " + title : "No search submitted"}
      </Text>
      <Text style={{ color: "white", fontSize: 24 }}>{"Dialog closes observed: " + closes}</Text>
    </View>
  );
}
```

## Roku limits

- `autoFocus` requests remote focus on [TextInput](TextInput.md). Press Select to open
  the editor. `Keyboard.dismiss()` cancels the current session and does
  nothing when none is active. It cannot roll back changes your app saved
  during live editing.
- `isVisible()` tracks the active session. It can become false before
  the host confirms closure. `metrics()` returns `undefined`. The dialog
  overlays the app, so events carry zero dimensions and zero duration.
  `scheduleLayoutAnimation()` does nothing.
- `keyboardDidShow` and `keyboardDidHide` require a host session with a
  `closed` promise. The Will and frame events never fire. The subscriptions
  cover all editors. Remove your own subscription when the screen unmounts.

## Troubleshooting

If the counter stays at zero, check whether the host resolves `closed`
with `true`. Hide waits for both the editor result and that confirmation.
Opening another editor or unmounting the field can suppress a late hide.
Use `onSubmitEditing` to start a search and `onBlur` to finish local editing
even when no hide arrives. For keyboard spacing see
[KeyboardAvoidingView](KeyboardAvoidingView.md).
