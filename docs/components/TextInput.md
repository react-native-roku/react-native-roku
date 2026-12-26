# TextInput

[Component reference](README.md) · [Source](../../src/react-native/textInput.ts) · [Tests](../../src/react-native/textInput.remote.test.ts)

Keep the draft separate from the submitted search. Type part of a title,
cancel, then try again and submit. The results label changes only on
submission.

```tsx
import { useState } from "react";
import { Text, TextInput, View } from "react-native";

export default function Search() {
  const [draft, setDraft] = useState("");
  const [query, setQuery] = useState("");
  return (
    <View style={{ padding: 24 }}>
      <TextInput
        autoFocus
        accessibilityLabel="Search titles"
        placeholder="Select to search"
        maxLength={80}
        value={draft}
        onChangeText={setDraft}
        onSubmitEditing={({ nativeEvent }) => setQuery(nativeEvent.text)}
        style={{ backgroundColor: "#eeeeee", color: "black", padding: 16 }}
      />
      <Text>{query ? "Results for " + query : "No search submitted"}</Text>
    </View>
  );
}
```

## Roku limits

- `autoFocus` requests remote focus. Select or the ref’s `focus()`
  opens the editor. `onFocus`, `onBlur` and `isFocused()` refer to the
  keyboard session. `multiline` changes the displayed line limit.
- The [dialog request](../../src/services/textEntryRequest.ts) allows
  1–4096 UTF-16 code units for `maxLength`. The field can truncate the
  returned value further. Keep the title within 256 units. Its first
  choice is `aria-label`, then `accessibilityLabel`, then `placeholder`.
- An editor can publish live changes before cancellation. Cancellation
  skips `onSubmitEditing`. It does not undo app state already set by
  `onChangeText`. `secureTextEntry` masks the label and requests a
  password editor.

## Troubleshooting

If the keyboard stays closed, check `readOnly` (which takes precedence
over `editable`), `inputMode="none"` and `showSoftInputOnFocus={false}`.
A custom host needs a text entry port. If a controlled value snaps back,
update its state in `onChangeText` and clear that state to reset it.
For a dialog that closes without a hide event, check the
[Keyboard session and closure rules](Keyboard.md).
