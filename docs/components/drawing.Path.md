# drawing.Path

[Component reference](README.md) · [Source](../../src/vector/svgElements.ts) · [Tests](../../src/vector/svgPath.test.ts)

Draw a bookmark next to a watch list label. The shape belongs inside
`shapes()`. The example keeps the text separate so a missing icon
does not hide the destination.

```tsx
import { Text, View } from "react-native";
import { DynamicSvg, Path, shapes } from "react-native-roku/drawing";
import { useElement } from "react-native-roku/primitives";

const icon = shapes(
  <Path d="M14 6 H50 V56 L32 42 L14 56 Z" stroke="#f4cc56" strokeWidth={4} fill="none" />,
);
const box = [0, 0, 64, 64];

export default function WatchLater() {
  const props = { style: { width: 64, height: 64 } };
  const element = useElement(props, null);
  return (
    <View style={{ padding: 32, backgroundColor: "#152236" }}>
      <DynamicSvg props={props} element={element} box={box}>
        {icon}
      </DynamicSvg>
      <Text style={{ color: "white", fontSize: 28 }}>Watch later</Text>
    </View>
  );
}
```

## Roku limits

The [path reader](../../src/vector/svgPath.ts) flattens lines, curves and
arcs into points. It accepts relative and absolute commands. This path
uses `Z` to stroke the closing edge. Fill uses nonzero winding, so a
hole needs a contour wound in the opposite direction.

Keep `d` within 200,000 UTF-16 code units and the result within 16,384
points. Curve and arc segments count toward the point budget. Each
coordinate must be finite and have magnitude at most 10,000,000.

## Troubleshooting

If an outline fills in, check `fill`. It defaults to black. If a path
vanishes while other shapes remain, check for `C09_SVG_PATH` in a
development build. [DynamicSvg](DynamicSvg.md) skips a path it cannot
parse by default. Verify the command letters and supply both arc flags
as zero or one.
