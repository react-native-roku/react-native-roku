# drawing.Circle

[Component reference](README.md) · [Source](../../src/vector/svgElements.ts) · [Tests](../../src/vector/svg.test.ts)

Use a red disc beside the Recordings destination. The visible text names
the destination without relying on color. This is a static menu icon.
It does not indicate that a recording is in progress.

```tsx
import { Text, View } from "react-native";
import { DynamicSvg, Circle, shapes } from "react-native-roku/drawing";
import { useElement } from "react-native-roku/primitives";

const icon = shapes(<Circle cx={32} cy={32} r={22} fill="#ff6759" />);
const box = [0, 0, 64, 64];

export default function RecordingsLabel() {
  const props = { style: { width: 64, height: 64 } };
  const element = useElement(props, null);
  return (
    <View style={{ padding: 32, backgroundColor: "#152236" }}>
      <DynamicSvg props={props} element={element} box={box}>
        {icon}
      </DynamicSvg>
      <Text style={{ color: "white", fontSize: 28 }}>Recordings</Text>
    </View>
  );
}
```

## Roku limits

The [dynamic renderer](../../src/vector/dynamicSvg.tsx) samples the
outline at 129 points including the closing point. `cx` and `cy`
position the center. `r` supplies both radii unless `rx` or `ry`
overrides one. Keep the radius positive and leave room for the stroke.

## Troubleshooting

A missing radius defaults to zero. If the disc looks cut off, check
the box before changing its color. This circle spans 10 to 54 along
both axes, inside a 64-unit square. Use [Ellipse](drawing.Ellipse.md)
for an intentionally wider shape.
