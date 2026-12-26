# RefreshControl

[Component reference](README.md) · [Source](../../src/react-native/refreshControl.ts) · [Tests](../../src/react-native/refreshControl.test.ts)

Provide a focusable refresh button above a schedule. Pass the screen’s
real reload function and pending state to this component.

```tsx
import { Button, RefreshControl, ScrollView, Text, View } from "react-native";

type Props = { pending: boolean; reload: () => void; summary: string };

export default function Guide({ pending, reload, summary }: Props) {
  return (
    <View>
      <Button
        title={pending ? "Updating…" : "Refresh guide"}
        disabled={pending}
        onPress={reload}
      />
      <ScrollView
        style={{ height: 200 }}
        refreshControl={<RefreshControl refreshing={pending} onRefresh={reload} />}
      >
        <Text>{summary}</Text>
      </ScrollView>
    </View>
  );
}
```

## Roku limits

The remote has no pull gesture. `RefreshControl` returns `null` and
never calls `onRefresh`. Passing it to `ScrollView` or `FlatList`
does not draw a spinner. The button is the Roku refresh path.

## Troubleshooting

If updates seem stuck, check whether Select reached `reload` and whether
the parent clears `pending` on success and failure. Display an error
and re-enable the button when retry is possible.
