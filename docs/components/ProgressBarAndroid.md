# ProgressBarAndroid

[Component reference](README.md) · [Source](../../src/react-native/platformOnly.ts) · [Tests](../../src/react-native/platformOnly.test.ts)

When you know the amount completed, draw the progress yourself. Show
the Android compatibility control only while the total is unknown.

```tsx
import { ProgressBarAndroid, Text, View } from "react-native";

export default function BufferStatus({ percent }: { percent: number | null }) {
  if (percent === null || !Number.isFinite(percent)) {
    return <ProgressBarAndroid indeterminate color="#2456ad" />;
  }
  const value = Math.min(100, Math.max(0, Math.round(percent)));
  return (
    <View>
      <Text>{value}% buffered</Text>
      <View style={{ width: 300, height: 8, backgroundColor: "#aaaaaa" }}>
        <View style={{ width: 3 * value, height: 8, backgroundColor: "#2456ad" }} />
      </View>
    </View>
  );
}
```

## Roku limits

With `indeterminate` omitted or true, Roku renders an
[ActivityIndicator](ActivityIndicator.md) with the supplied color and
style. With `indeterminate={false}` it returns `null`. The compatibility
path warns with `C32_PLATFORM_API` in development.

## Troubleshooting

A missing determinate bar is expected. Supply a measured, finite
percentage to the custom bar and use an unknown state until you have
a valid total. Keep the numeric label for viewers who cannot distinguish
the track and fill colors.
