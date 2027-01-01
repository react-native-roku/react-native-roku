# Animated.SectionList

[Component reference](README.md) · [Source](../../src/animation/legacyAnimated.ts) · [Tests](../../src/animation/legacyAnimated.test.ts)

Fade in a short schedule on mount. Keep section identity stable while
the viewer moves through the broadcasts.

```tsx
import { useEffect } from "react";
import { Animated, Button, Text, useAnimatedValue } from "react-native";

const days = [{ key: "Tonight", data: ["News", "Film"] }];

export default function Tonight({ open }: { open: (name: string) => void }) {
  const opacity = useAnimatedValue(0.5);
  useEffect(() => {
    const fade = Animated.timing(opacity, { toValue: 1, duration: 180 });
    fade.start();
    return () => fade.stop();
  }, [opacity]);
  return (
    <Animated.SectionList<string, { key: string }>
      sections={days}
      style={{ height: 220, opacity }}
      renderSectionHeader={({ section }) => <Text>{section.key}</Text>}
      renderItem={({ item }) => <Button title={item} onPress={() => open(item)} />}
    />
  );
}
```

## Roku limits

The outer style is animated. The wrapper uses the same
[SectionList](SectionList.md) implementation for headers, separators
and location indices. Animating opacity adds no sticky header behavior.

## Troubleshooting

If the fade repeats while navigating, look for a changing component
key or a parent that remounts the list. For a transition on one section
title only, render [Animated.Text](Animated.Text.md) in the header.
