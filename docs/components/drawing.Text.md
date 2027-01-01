# drawing.Text

[Component reference](README.md) · [Source](../../src/vector/svgElements.ts) · [Tests](../../src/vector/svg.test.ts)

Center a short channel number on a badge. Alias the drawing marker to
distinguish it from the React Native label underneath. The rectangle
and number share a 144 by 72 drawing box.

```tsx
import { Text, View } from "react-native";
import { DynamicSvg, Text as DrawingText, Rect, shapes } from "react-native-roku/drawing";
import { useElement } from "react-native-roku/primitives";

const icon = shapes(
  <>
    <Rect width={144} height={72} fill="#3258ac" />
    <DrawingText x={72} y={56} textAnchor="middle" fontSize={40} fill="white">
      12
    </DrawingText>
  </>,
);
const box = [0, 0, 144, 72];

export default function ChannelNumber() {
  const props = { style: { width: 144, height: 72 } };
  const element = useElement(props, null);
  return (
    <View style={{ padding: 32, backgroundColor: "#152236" }}>
      <DynamicSvg props={props} element={element} box={box}>
        {icon}
      </DynamicSvg>
      <Text style={{ color: "white", fontSize: 28 }}>Channel number</Text>
    </View>
  );
}
```

## Roku limits

A [drawing label](../../src/vector/dynamicSvg.tsx) accepts a single
string or number. It uses the native text component between bitmap
layers. A `TSpan` child or multiple child values skip the label
(`C09_SVG_TEXT`). Format the whole value first.

`textAnchor="middle"` subtracts half the measured label width from `x`.
`"end"` subtracts the full width. At scale 1 with a zero origin, the
top is `y - fontSize`, or 16 in this example. This calculation does
not use the font's measured baseline.

## Troubleshooting

If a dark badge looks empty, set `fill` on the label. It defaults to
black when there is no inherited fill. The label takes its text color
from `fill`, so a white `stroke` alone will leave the number black.

If a number shifts after the first frame, check the measured width.
The anchor starts with width zero and updates after layout. For
paragraphs, line limits or styled runs, use [React Native Text](Text.md)
outside the drawing.
