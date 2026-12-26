# RefreshControl

[Component reference](README.md) · [Source](../../src/react-native/refreshControl.ts) · [Tests](../../src/react-native/refreshControl.test.ts)

Provide a focusable refresh button above a schedule. Keep it mounted
while the request runs and ignore extra Select presses while pending.
Pass the screen’s reload function, pending state and last known schedule.

```tsx
import { Button, RefreshControl, ScrollView, Text, View } from "react-native";

type Props = { pending: boolean; reload: () => void; summary: string };

export default function Guide({ pending, reload, summary }: Props) {
  return (
    <View>
      <Button
        title={pending ? "Updating…" : "Refresh guide"}
        aria-busy={pending}
        onPress={() => {
          if (!pending) reload();
        }}
      />
      <ScrollView
        style={{ height: 200 }}
        refreshControl={<RefreshControl refreshing={pending} onRefresh={reload} />}
      >
        <Text style={{ color: "white" }}>{summary}</Text>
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
the parent clears `pending` on success and failure. If a request fails,
keep the previous summary visible and show a retry message. Changing
the button label alone does not block another call to `reload`.
