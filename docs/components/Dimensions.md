# Dimensions

[Component reference](README.md) · [Source](../../src/react-native/environment.ts) · [Tests](../../src/react-native/environment.test.ts)

Fit four program cards into a row with the same space on each side.
Keep layout measurements in points. Convert a length to pixels only
when a consumer needs pixels.

```tsx
import { Button, PixelRatio, View, useWindowDimensions } from "react-native";

const channels = ["News", "Sports", "Films", "Music"];

export default function Channels({ tune }: { tune: (name: string) => void }) {
  const { width } = useWindowDimensions();
  const margin = 48;
  const gap = 24;
  const available = width - margin * 2 - gap * (channels.length - 1);
  const card = PixelRatio.roundToNearestPixel(available / channels.length);
  return (
    <View style={{ flexDirection: "row", paddingHorizontal: margin, gap }}>
      {channels.map((name) => (
        <View key={name} style={{ width: card }}>
          <Button title={name} onPress={() => tune(name)} />
        </View>
      ))}
    </View>
  );
}
```

## Roku limits

- `Dimensions.get("window")` and `Dimensions.get("screen")` return
  the same logical viewport. `useWindowDimensions()` subscribes to
  changes. `Dimensions.set` cannot resize the mounted root.
- For the default 1920 × 1080 viewport, the example allocates 438
  points per card. With [native UI sizing](../../src/scene/uiResolution.ts),
  `PixelRatio.getPixelSizeForLayoutSize(438)` gives 292 pixels on a
  1280 × 720 UI at scale 2/3 and 438 pixels at scale 1. The video
  resolution does not determine the UI scale.
- `PixelRatio.getFontScale()` returns 1. Choose a size that is legible
  from the couch and check labels at each supported resolution.

## Troubleshooting

A module-level read before the first mount falls back to 1920 × 1080 at
scale 1. After the last root unmounts, the read can return its last size.
Read inside the rendered screen to get the current metrics.

If a row overflows in a side panel, measure that panel with
[View](View.md) `onLayout`. Window width includes the space taken by
other panels. For a grid that scrolls, see [FlatList](FlatList.md).
