# View

[Component reference](README.md) · [Source](../../src/react-native/primitives.ts) · [Tests](../../src/react-native/viewBackground.test.ts)

Group a progress strip with its label. The outer strip clips the fill.
Pass a watched fraction from your screen state.

```tsx
import { Text, View } from "react-native";

export default function WatchProgress({ fraction }: { fraction: number }) {
  if (!Number.isFinite(fraction)) return <Text>Progress unavailable</Text>;
  const progress = Math.min(1, Math.max(0, fraction));
  return (
    <View style={{ padding: 16 }}>
      <Text>{Math.round(progress * 100)}% watched</Text>
      <View style={{ width: 320, height: 10, backgroundColor: "#546174", overflow: "hidden" }}>
        <View style={{ width: 320 * progress, height: 10, backgroundColor: "#5fcfff" }} />
      </View>
    </View>
  );
}
```

## Roku limits

Use `overflow: "hidden"` to clip children. A rounded background alone
does not request child clipping. Rounded surfaces need the host’s
OpenGL effects capability. With no effects, the background draws square
corners. Use finite, nonnegative border widths.

`View` exposes remote `onPressIn` and `onPressOut` observers. Use
[Pressable](Pressable.md) for an action with `onPress` and focused styles.

## Troubleshooting

If a focus ring is cut off, move it to a wrapper outside the clipped
artwork. For `C03_ROUNDED_SURFACE` check host capabilities before changing
radii. Keep the layout readable with square corners.
