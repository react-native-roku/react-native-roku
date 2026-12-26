# drawing.G

[Component reference](README.md) · [Source](../../src/vector/svgElements.ts) · [Tests](../../src/vector/svg.test.ts)

Use a group for the two triangles on a skip control. Compare the opacity
of the leading and trailing shapes. The label is outside the drawing.

```tsx
import { Text, View } from "react-native";
import { DynamicSvg, G, Path, shapes } from "react-native-roku/drawing";
import { useElement } from "react-native-roku/primitives";

const icon = shapes(
  <G color="#72dccf" fill="currentColor" opacity={0.8}>
    <Path d="M8 6 L44 32 L8 58 Z" />
    <Path d="M48 6 L84 32 L48 58 Z" opacity={0.5} />
  </G>,
);
const box = [0, 0, 96, 64];

export default function SkipForward() {
  const props = { style: { width: 96, height: 64 } };
  const element = useElement(props, null);
  return (
    <View style={{ padding: 32, backgroundColor: "#152236" }}>
      <DynamicSvg props={props} element={element} box={box}>
        {icon}
      </DynamicSvg>
      <Text style={{ color: "white", fontSize: 28 }}>Skip forward</Text>
    </View>
  );
}
```

## Roku limits

The [group implementation](../../src/vector/dynamicSvg.tsx) walks
`shapes(children)` and passes attributes down. A child can override
`fill` or `stroke`. Group and child opacity multiply, so the first
triangle uses 0.8 and the second uses 0.4 before fill opacity.

The group does not create its own layout box. Transforms, masks and clip
paths are ignored. Put the offset into each child's coordinates.

## Troubleshooting

If your icon is empty, check whether a custom React component sits
inside `G`. `shapes` accepts marker elements and fragments. It skips
other child components (`C09_SVG_CHILD`). To tint both triangles, keep
`fill="currentColor"` on the group and set `color` explicitly.
