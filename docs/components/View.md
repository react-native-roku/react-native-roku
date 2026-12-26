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

If two cards share a `nativeID`, the [direct renderer](../../src/direct/placements.ts)
can assign the second a placement ID such as `poster~2`. The development
warning `C03_VIEW_ID` can appear only once even when many cards collide.
Give each card a unique ID, including the shelf when the same episode
appears on two shelves. Even with [strict checks](../getting-started.md#reject-a-fallback-during-testing),
this path can silently assign suffixes in production.

If a focus ring is cut off, move it to a wrapper outside the clipped
artwork. For `C03_ROUNDED_SURFACE`, read the message in a development
build. Check the values even on a device that supports rounded corners.

- **Invalid radius.** Check `borderRadius` and each corner override.
  Use finite, nonnegative numbers in layout units. To draw a circle
  in a 64-by-64 view, use `borderRadius: 32`. Avoid `"50%"` and `"32px"`.
  Correct invalid values even if a build draws square corners and
  continues. The [surface code](../../src/graphics/surfaces.ts) scales
  radii down when adjacent corners would overlap.
- **Missing OpenGL effect.** A valid radius can still produce square
  corners. Keep the layout readable without rounding.

`C03_ROUNDED_CLIP` can appear separately when the renderer lacks
corner masks. Check whether a poster still covers the corners of its
parent even when the background itself looks rounded.
