# DynamicSvg

[Component reference](README.md) · [Source](../../src/vector/dynamicSvg.tsx) · [Tests](../../src/vector/svg.test.ts)

For library authors using [the drawing entry](../library-support.md).
This example uses a play icon and a text label on the same button.
Pass the shape data through `shapes` before rendering. The label still
identifies the action if no bitmap appears.

```tsx
import { Pressable, Text } from "react-native";
import { DynamicSvg, Path, shapes } from "react-native-roku/drawing";
import { useElement } from "react-native-roku/primitives";

const triangle = shapes(<Path d="M6 3 L21 12 L6 21 Z" />);
const box = [0, 0, 24, 24];

function PlayIcon() {
  const props = { style: { width: 24, height: 24 }, fill: "white" };
  const element = useElement(props, null);
  return (
    <DynamicSvg props={props} element={element} box={box}>
      {triangle}
    </DynamicSvg>
  );
}

export default function PlayButton({ play }: { play: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Play"
      onPress={play}
      style={({ focused }) => ({
        flexDirection: "row",
        padding: 16,
        backgroundColor: focused ? "#2456ad" : "#192238",
      })}
    >
      <PlayIcon />
      <Text style={{ color: "white", marginLeft: 8 }}>Play</Text>
    </Pressable>
  );
}
```

## Roku limits

- `box` holds the left, top, width and height in drawing coordinates.
  Supply positive dimensions and a measured layout. The drawing waits
  for a positive layout size. Bitmap scale accounts for pixel density
  and is capped at one pixel per drawing unit.
- [Each bitmap layer](../../src/vector/svgPixels.ts) accepts 1–2,048
  pixels per dimension and at most 2,048 paint commands. Consecutive
  paint operations share a layer. Text separates layers.
- A [path](../../src/vector/svgPath.ts) can contain up to 200,000
  UTF-16 code units and produce up to 16,384 points. Keep coordinate
  magnitudes at or below 10,000,000. Curves and arcs add points.

### Drawing elements

The [element exports](../../src/vector/svgElements.ts) describe inputs
to `shapes`. Mounting a shape marker as a React component throws
`C09_SVG_CONTEXT`. Use the drawing entry for the names below.

- [Path](drawing.Path.md) draws a bookmark outline from `d`.
  [Line](drawing.Line.md) uses `x1`, `y1`, `x2` and `y2` to mark chapters.
- [Rect](drawing.Rect.md) uses `x`, `y`, `width` and `height`. Corners
  stay square even with `rx` or `ry`. [Circle](drawing.Circle.md) takes
  `cx`, `cy` and `r`. [Ellipse](drawing.Ellipse.md) uses two radii.
- [G](drawing.G.md) passes paint attributes to its children. Group and child opacity
  multiply. Use `currentColor` with an explicit color for tinted icons.
- [Drawing Text](drawing.Text.md) accepts a string or number. It uses a separate text
  label. `TSpan` children prevent that label from being drawn.
- `Defs` adds no visible geometry. `Use`, `Symbol`, `Image`, `Polygon`,
  `Polyline`, `Pattern`, `LinearGradient`, `RadialGradient`, `Stop`,
  `ClipPath` and `Mask` have no dynamic drawing implementation.
  For a gradient backdrop see [the separate host component](LinearGradient.md).
- Filters, transforms, masks and clip paths do not apply to dynamic
  shapes. Convert points to a path or supply a packaged [Image](Image.md)
  when the effect is essential.

## Troubleshooting

For a blank icon, check layout first. `C09_RASTER_PORT` means the
[bitmap provider](../../src/graphics/BitmapLayer.tsx) is missing.
`C09_RASTER_BUDGET` calls for a smaller bitmap or fewer operations.
For partially missing shapes check `C09_SVG_PATH`, `C09_SVG_SHAPE` and
`C09_SVG_CHILD`. A custom component inside `shapes` gets skipped.
Pass the actual shape elements or a fragment of them.
