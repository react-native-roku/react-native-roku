# Animated.Text

[Component reference](README.md) · [Source](../../src/animation/legacyAnimated.ts) · [Tests](../../src/animation/animatedDriver.test.ts)

Have the parent pass the focused title. Update the words immediately
and animate the label back to full opacity.

```tsx
import { useEffect } from "react";
import { Animated, useAnimatedValue } from "react-native";

export default function FocusTitle({ title }: { title: string }) {
  const opacity = useAnimatedValue(1);
  useEffect(() => {
    opacity.setValue(0.55);
    const reveal = Animated.timing(opacity, { toValue: 1, duration: 150 });
    reveal.start();
    return () => reveal.stop();
  }, [opacity, title]);
  return (
    <Animated.Text numberOfLines={1} style={{ opacity, width: 520 }}>
      {title}
    </Animated.Text>
  );
}
```

## Roku limits

The wrapper animates style fields. The text itself still comes from
React children and follows [Text](Text.md) line and font limits.
[Timing](../compatibility.md#motion) runs in JavaScript.

## Troubleshooting

If a label lags while navigating quickly, remove the fade and check
the focus callback by itself. Keep a visible focus cue on the card even
when the label is between updates.
