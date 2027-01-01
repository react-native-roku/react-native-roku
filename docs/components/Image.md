# Image

[Component reference](README.md) · [Source](../../src/react-native/image.ts) · [Tests](../../src/react-native/image.api.test.ts)

Keep the episode title visible if artwork fails. This example uses the
starter’s local cover file. Change the source to an unreachable test URI
to exercise the failure label.

```tsx
import { useState } from "react";
import { Image, Text, View } from "react-native";
import cover from "./catalog-cover.png";

export default function Artwork() {
  const [failed, setFailed] = useState(false);
  return (
    <View>
      <Image
        source={cover}
        style={{ width: 360, height: 160 }}
        resizeMode="contain"
        resizeMethod="resize"
        onLoad={() => setFailed(false)}
        onError={() => setFailed(true)}
      />
      <Text>Coastal trail</Text>
      {failed && <Text>Artwork unavailable</Text>}
    </View>
  );
}
```

## Roku limits

- The Roku Poster requests the URI without custom headers. Nonempty
  `headers` trigger `C08_IMAGE_HEADERS`. A bare numeric asset ID cannot
  supply a URI. Use [packaged assets](../getting-started.md#static-images).
- For an array of sources, the closest pixel area wins when the style
  supplies a positive area. Otherwise the first entry with a string URI
  wins. `srcSet` is ignored. `repeat` does not tile. `cover` is the default.
- `onLoad` waits for ready status and positive bitmap dimensions.
  Read `nativeEvent.source` for the decoded dimensions. `onDisplay`
  signals a renderable bitmap. It cannot confirm a physical frame.
  `queryCache` always resolves to an empty object.

`contain` keeps the whole poster visible. `resizeMethod="resize"`
asks for a decode sized to the frame. The decoded dimensions can
differ from the source file. Use [`Image.getSize`](../compatibility.md#image-api)
for a separate size lookup with a mounted root. A simultaneous
`prefetch` uses a different, bounded load.

## Troubleshooting

For missing posters, check the resolved URI, frame dimensions and
whether the origin requires headers. Use `onError` to distinguish a
failed load from cropping. Try `contain` to see the complete image.
An empty cache result says nothing about whether it loaded.

If a card stays blank, check its measured size first. A bounded
Poster with an empty frame gets no URI. A missing source also creates
no load, so avoid requiring `onError` to show a fallback in that case.

When recycling a card, change `recyclingKey` to the new item ID if the
URI stays the same. This [resets the Poster](../../src/react-native/image.lifetimes.test.ts),
including an earlier failure. Reset any local failure label too, for
example by rendering `<Artwork key={episode.id} />` in the parent.
`onLoadStart` depends on a native loading report. Once the source is
replaced, the old load can stop without `onLoadEnd`. Clear the previous
spinner when switching items.
