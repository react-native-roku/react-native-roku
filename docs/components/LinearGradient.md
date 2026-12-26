# LinearGradient

[Component reference](README.md) · [Source](../../src/react-native/linearGradient.ts) · [Tests](../../src/react-native/gracefulDegradation.test.ts)

For a Roku-specific title band use the view exported from `/primitives`.
Choose colors that keep the label readable even with a solid background.

```tsx
import { Text } from "react-native";
import { LinearGradient } from "react-native-roku/primitives";

export default function TitleBand() {
  return (
    <LinearGradient
      colors={["#15345c", "#0a1323"]}
      start={{ x: 0, y: 0.5 }}
      end={{ x: 1, y: 0.5 }}
      style={{ width: 640, height: 96, justifyContent: "center" }}
    >
      <Text style={{ color: "white", padding: 16 }}>Recently added</Text>
    </LinearGradient>
  );
}
```

## Roku limits

The default direction is top center to bottom center. The native
effect supports two to eight colors. More than eight are sampled down
to eight. A `locations` array of the wrong length gives evenly spaced
stops. The effect has no dither switch. Without OpenGL effects a nonempty
palette draws a solid channel-wise average of the retained colors.

## Troubleshooting

For `C03_GRADIENT` check the number of colors, stop count and host
effects capability. Check the import too. The `LinearGradient` export
from `/drawing` is an SVG definition and cannot replace this view.
