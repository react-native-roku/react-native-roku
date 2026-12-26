# ActivityIndicator

[Component reference](README.md) · [Source](../../src/react-native/activityIndicator.ts) · [Tests](../../src/react-native/activityIndicator.test.ts)

Keep the title in place when a guide finishes loading. Pass the real
request state and show a separate message on failure.

```tsx
import { ActivityIndicator, Text, View } from "react-native";

type Props = { pending: boolean; error?: string };

export default function GuideStatus({ pending, error }: Props) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center" }}>
      <ActivityIndicator animating={pending} size="large" color="#2456ad" style={{ width: 56 }} />
      <Text>{pending ? "Loading guide…" : error || "Guide ready"}</Text>
    </View>
  );
}
```

## Roku limits

`small` is 20 and `large` is 36. Finite numeric sizes are limited to
1–512. A nonfinite size uses 20. The default is small and animating.
Stopping hides the spinner by default but leaves the wrapper mounted.
`hidesWhenStopped={false}` shows stationary bars. A supporting host can
rotate the spinner in SceneGraph. Otherwise timed rotation is used.

## Troubleshooting

If the label jumps, reserve space with the wrapper style. Check
`C03_SPINNER_SIZE` for size adjustments and `C03_SPINNER_ANIMATION`
for a failed native start. A moving spinner cannot tell you whether the
request has completed.
