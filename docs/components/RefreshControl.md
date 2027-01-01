# RefreshControl

[Component reference](README.md) · [Source](../../src/react-native/refreshControl.ts) · [Tests](../../src/react-native/refreshControl.test.ts)

Provide a focusable refresh button above a schedule. Keep it mounted
while the request runs and ignore extra Select presses while pending.
Pass the screen’s reload function, pending state and last known schedule.
Keep `status` short, for example “Updated 12 listings” or “Update failed.
Select Refresh guide to retry.”

```tsx
import { Button, RefreshControl, ScrollView, Text, View } from "react-native";

type Props = { pending: boolean; reload: () => void; summary: string; status: string };

export default function Guide({ pending, reload, summary, status }: Props) {
  return (
    <View>
      <Button
        title={pending ? "Updating…" : "Refresh guide"}
        aria-busy={pending}
        onPress={() => {
          if (!pending) reload();
        }}
      />
      <Text aria-live="polite" aria-busy={pending} style={{ color: "white" }}>
        {pending ? "Checking listings…" : status}
      </Text>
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

Keep the status line mounted. While it is busy, the
[announcer](../../src/react-native/root/announcer.ts) skips its live
updates. When the request finishes, a changed message can queue for
Audio Guide without moving focus from the button. Repeating the same
status on the same mounted view can stay silent. Check both the visible
message and [screen reader behavior](AccessibilityInfo.md) on the TV.
