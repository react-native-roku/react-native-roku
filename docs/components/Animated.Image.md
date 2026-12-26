# Animated.Image

[Component reference](README.md) · [Source](../../src/animation/legacyAnimated.ts) · [Tests](../../src/react-native/image.lifetimes.test.ts)

Start the fade only when the image reports its bitmap. Use a separate
fallback if the load fails.

```tsx
import { useEffect, useState } from "react";
import { Animated, Text, useAnimatedValue } from "react-native";
import cover from "./catalog-cover.png";

export default function Cover() {
  const opacity = useAnimatedValue(0.3);
  const [failed, setFailed] = useState(false);
  useEffect(() => () => opacity.stopAnimation(), [opacity]);
  if (failed) return <Text>Cover unavailable</Text>;
  return (
    <Animated.Image
      source={cover}
      onLoad={() => Animated.timing(opacity, { toValue: 1, duration: 200 }).start()}
      onError={() => setFailed(true)}
      style={{ width: 480, height: 200, opacity }}
    />
  );
}
```

## Roku limits

The style wrapper changes opacity. It does not animate the URI,
supply a native crossfade or decode animation frames. The underlying
[Image](Image.md) still uses a Poster.

## Troubleshooting

For reused cards, reset the opacity and failure state when changing
the image, for example by keying this component by URI. Check `onLoad`
and `onError` before investigating timing.
