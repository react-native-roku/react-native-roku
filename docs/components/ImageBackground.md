# ImageBackground

[Component reference](README.md) · [Source](../../src/react-native/image.ts) · [Tests](../../src/react-native/imageBackgroundProps.test.ts)

Dim the image behind a title while leaving the title opaque. The
starter includes the cover used here.

```tsx
import { ImageBackground, Text } from "react-native";
import cover from "./catalog-cover.png";

export default function Banner() {
  return (
    <ImageBackground
      source={cover}
      style={{ width: 560, height: 220, backgroundColor: "black", justifyContent: "flex-end" }}
      imageStyle={{ opacity: 0.45 }}
    >
      <Text style={{ color: "white", padding: 24 }}>Tonight’s premiere</Text>
    </ImageBackground>
  );
}
```

## Roku limits

This deprecated wrapper uses a `View` with an absolutely positioned
[Image](Image.md) followed by the children. `style` and the forwarded ref
belong to the wrapper. `imageStyle` and `imageRef` belong to the image.
Poster loading, cropping and header limits still apply.

## Troubleshooting

If the title dims too, move `opacity` from `style` to `imageStyle`. If
the poster has no room, size the wrapper explicitly. For new screens,
compose a [View](View.md), an absolute image and the content directly.
