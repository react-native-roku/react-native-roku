# drawing.Line

[Component reference](README.md) · [Source](../../src/vector/svgElements.ts) · [Tests](../../src/vector/svg.test.ts)

Mark a chapter boundary in a preview of the next chapter. The colored
and white lines leave a visible gap without relying on a dashed stroke.
For a live progress bar, omit the played segment while its endpoints
coincide. The stroke renderer skips a line of zero length. To show a dot
at the starting position, draw a [Circle](drawing.Circle.md) there.

```tsx
import { Text, View } from "react-native";
import { DynamicSvg, Line, shapes } from "react-native-roku/drawing";
import { useElement } from "react-native-roku/primitives";

const icon = shapes(
  <>
    <Line x1={8} y1={16} x2={72} y2={16} stroke="#72dccf" strokeWidth={8} strokeLinecap="butt" />
    <Line x1={88} y1={16} x2={152} y2={16} stroke="white" strokeWidth={8} strokeLinecap="butt" />
  </>,
);
const box = [0, 0, 160, 32];

export default function ChapterBreak() {
  const props = { style: { width: 160, height: 32 } };
  const element = useElement(props, null);
  return (
    <View style={{ padding: 32, backgroundColor: "#152236" }}>
      <DynamicSvg props={props} element={element} box={box}>
        {icon}
      </DynamicSvg>
      <Text style={{ color: "white", fontSize: 28 }}>Next chapter</Text>
    </View>
  );
}
```

## Roku limits

`Line` supplies two points to the [stroke renderer](../../src/vector/svgPixels.ts).
Give it a visible `stroke` and positive `strokeWidth`. A fill alone has no
area to cover. Set `strokeLinecap="butt"` on the line to cut the stroke
at its endpoints. [DynamicSvg](DynamicSvg.md) does not forward a
`strokeLinecap` from its root props to these lines.

## Troubleshooting

If chapter marks touch, check the end caps and leave a gap in drawing
coordinates. Here the first line ends at 72 and the second starts at 88. If the marks disappear on a smaller UI, check the scaled width
and the contrast against the background.
