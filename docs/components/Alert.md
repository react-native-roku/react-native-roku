# Alert

[Component reference](README.md) · [Source](../../src/react-native/alert.ts) · [Tests](../../src/react-native/alert.test.ts)

Offer a way to keep a saved episode. Put the safe action first and
mark it preferred so a viewer can confirm Keep without moving focus.

```tsx
import { useState } from "react";
import { Alert, Button, Text, View } from "react-native";

export default function Downloads() {
  const [saved, setSaved] = useState(true);
  function confirm() {
    Alert.alert("Remove Night Sky?", "You can save it again later.", [
      { text: "Keep", style: "cancel", isPreferred: true },
      { text: "Remove", style: "destructive", onPress: () => setSaved(false) },
    ]);
  }
  return (
    <View>
      <Text>{saved ? "Night Sky · Saved" : "Night Sky"}</Text>
      <Button title={saved ? "Remove" : "Save"} onPress={saved ? confirm : () => setSaved(true)} />
    </View>
  );
}
```

## Roku limits

The example changes a local saved mark. The [dialog](../../src/react-native/alertDialog.ts)
uses a [Modal](Modal.md) and shows at most the first three buttons.
Omit the buttons or pass an empty list for OK. Focus is requested for
the first preferred button, otherwise the first non-cancel button,
otherwise the first button.

Back chooses the first cancel button. With no cancel button,
`cancelable: true` lets Back dismiss and run `onDismiss`. Otherwise
Back is consumed and the alert stays open. Alerts share a
[queue](../../src/react-native/alertQueue.ts) and appear one at a time.

## Troubleshooting

If no dialog appears, check that the application was mounted through
[mountApplication](../../src/application/mountApplication.ts), which
adds the alert host. `Alert.prompt` does not open an editor. Use
[TextInput](TextInput.md). For `C03_ALERT` check for a non-string
title, more than three buttons or a prompt call.
