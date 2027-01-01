# drawing.Rect

[Component reference](README.md) · [Source](../../src/vector/svgElements.ts) · [Tests](../../src/vector/svg.test.ts)

Show two bars beside a Pause label. A fragment lets `shapes()` collect
both rectangles in order. To make this an action, put the graphic and
label inside a [Pressable](Pressable.md) with a visible focus state.

```tsx
import { Text, View } from "react-native";
import { DynamicSvg, Rect, shapes } from "react-native-roku/drawing";
import { useElement } from "react-native-roku/primitives";

const icon = shapes(
  <>
    <Rect x={12} y={8} width={14} height={48} fill="white" />
    <Rect x={38} y={8} width={14} height={48} fill="white" />
  </>,
);
const box = [0, 0, 64, 64];

export default function PauseLabel() {
  const props = { style: { width: 64, height: 64 } };
  const element = useElement(props, null);
  return (
    <View style={{ padding: 32, backgroundColor: "#152236" }}>
      <DynamicSvg props={props} element={element} box={box}>
        {icon}
      </DynamicSvg>
      <Text style={{ color: "white", fontSize: 28 }}>Pause</Text>
    </View>
  );
}
```

## Roku limits

The [drawing implementation](../../src/vector/dynamicSvg.tsx) turns each
rectangle into a closed contour. It uses numeric `x`, `y`, `width` and
`height`. Missing dimensions default to zero. Nonzero `rx` or `ry`
leaves the corners square and triggers `C09_SVG_RECT` in development.
For a rounded silhouette, draw the outline with [Path](drawing.Path.md).

## Troubleshooting

If the bars merge, check each rectangle's bounds before changing the
viewport. The first spans x = 12 to 26 and the second starts at 38.
Their 12-unit gap is part of the artwork. Scaling [DynamicSvg](DynamicSvg.md)
down also scales that gap.
