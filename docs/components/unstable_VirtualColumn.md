# unstable_VirtualColumn

[Component reference](README.md) · [Source](../../src/react-native/platformOnly.ts) · [Tests](../../src/react-native/platformOnly.test.ts)

A shared subtitle menu might already use this column. Keep the choices
short enough to fit on screen. Check Up, Down and Select separately.

```tsx
import { useState } from "react";
import { Button, Text, unstable_VirtualColumn as Column } from "react-native";

export default function SubtitleMenu() {
  const [track, setTrack] = useState("Off");
  return (
    <Column style={{ width: 320 }}>
      <Text>Subtitles · {track}</Text>
      {["Off", "English", "Spanish"].map((name) => (
        <Button key={name} title={name} onPress={() => setTrack(name)} />
      ))}
    </Column>
  );
}
```

## Roku limits

The fallback renders a [View](View.md) with column direction, then
applies the supplied style. All children mount together. The example
only changes the selected label in React state. A player needs its
own track selection logic.

## Troubleshooting

A `C32_PLATFORM_API` development warning identifies the fallback.
`unstable_VirtualColumnGenerator.next` throws. If a library needs to
request rows on demand, use [VirtualizedList](VirtualizedList.md)
with a data source and count.
