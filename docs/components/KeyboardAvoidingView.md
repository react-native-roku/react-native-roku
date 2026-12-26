# KeyboardAvoidingView

[Component reference](README.md) · [Source](../../src/react-native/keyboardAvoidingView.ts) · [Tests](../../src/react-native/systemModules.test.ts)

Keep the form’s margins on the wrapper so they also apply on a TV.

```tsx
import { KeyboardAvoidingView, Text, TextInput } from "react-native";

export default function ProfileName() {
  return (
    <KeyboardAvoidingView behavior="padding" style={{ padding: 32 }}>
      <Text>Profile name</Text>
      <TextInput autoFocus defaultValue="Guest" accessibilityLabel="Edit profile name" />
    </KeyboardAvoidingView>
  );
}
```

## Roku limits

Roku uses a separate keyboard dialog. The component forwards its view
props to a regular `View` and ignores `behavior`, `enabled`,
`keyboardVerticalOffset` and `contentContainerStyle`.

## Troubleshooting

If the field has lost spacing from a shared screen, move that spacing
to `style` or add a child `View`. Highlight the field and press Select
to test [TextInput](TextInput.md). No layout shift is expected.
