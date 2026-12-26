# Animated.Text

[Component reference](README.md) · [Source](../../src/animation/legacyAnimated.ts) · [Tests](../../src/animation/animatedDriver.test.ts)

Have the parent pass the focused title and the reduced motion preference
from [AccessibilityInfo](AccessibilityInfo.md). Update the words immediately.
If the viewer enables reduced motion during a fade, restore full opacity.

```tsx
import { useEffect } from "react";
import { Animated, useAnimatedValue } from "react-native";

type Props = { title: string; reduceMotion: boolean };

export default function FocusTitle({ title, reduceMotion }: Props) {
  const opacity = useAnimatedValue(1);
  useEffect(() => {
    if (reduceMotion) {
      opacity.setValue(1);
      return;
    }
    opacity.setValue(0.55);
    const reveal = Animated.timing(opacity, { toValue: 1, duration: 150 });
    reveal.start();
    return () => reveal.stop();
  }, [opacity, title, reduceMotion]);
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

Move between cards before the 150 ms fade ends. The old effect stops
its animation before the new title starts one. If two episodes have
the same title, the effect sees no change. Include the episode ID in
the dependencies if each new selection should restart the fade.
