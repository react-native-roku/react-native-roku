# drawing.Ellipse

[Component reference](README.md) · [Source](../../src/vector/svgElements.ts) · [Tests](../../src/vector/svg.test.ts)

Draw a small eye for an accessibility menu with two shapes in the same
coordinate space. State the option in text alongside the artwork.

```tsx
import { Text, View } from "react-native";
import { DynamicSvg, Ellipse, Circle, shapes } from "react-native-roku/drawing";
import { useElement } from "react-native-roku/primitives";

const icon = shapes(
  <>
    <Ellipse cx={48} cy={32} rx={42} ry={24} fill="none" stroke="white" strokeWidth={4} />
    <Circle cx={48} cy={32} r={12} fill="#72dccf" />
  </>,
);
const box = [0, 0, 96, 64];

export default function AudioLabel() {
  const props = { style: { width: 96, height: 64 } };
  const element = useElement(props, null);
  return (
    <View style={{ padding: 32, backgroundColor: "#152236" }}>
      <DynamicSvg props={props} element={element} box={box}>
        {icon}
      </DynamicSvg>
      <Text style={{ color: "white", fontSize: 28 }}>Audio descriptions</Text>
    </View>
  );
}
```

## Roku limits

The [drawing code](../../src/vector/dynamicSvg.tsx) uses separate
horizontal and vertical radii. Here the diameter is 84 by 48 before
adding the stroke. The outline and center share a bitmap layer. A
nonempty `transform` on the shape has no effect on the geometry
(`C09_SVG_TRANSFORM`).

## Troubleshooting

If the oval becomes a line, check both radii. Missing values fall back to
`r` and then zero. If a later shape hides the center, inspect the order
of the children and make sure the outline has `fill="none"`.
