# Animated.FlatList

[Component reference](README.md) · [Source](../../src/animation/legacyAnimated.ts) · [Tests](../../src/animation/legacyAnimated.test.ts)

Dim a shelf while its choices are unavailable. Disable activation
independently so the dimmed controls do not receive focus.

```tsx
import { useEffect } from "react";
import { Animated, Button, useAnimatedValue } from "react-native";

type Props = { busy: boolean; pick: (item: string) => void };

export default function Stations({ busy, pick }: Props) {
  const opacity = useAnimatedValue(1);
  useEffect(() => {
    const fade = Animated.timing(opacity, { toValue: busy ? 0.5 : 1, duration: 160 });
    fade.start();
    return () => fade.stop();
  }, [busy, opacity]);
  return (
    <Animated.FlatList
      data={["News", "Classical", "Jazz"]}
      style={{ height: 240, opacity }}
      renderItem={({ item }) => (
        <Button title={item} disabled={busy} onPress={() => pick(item)} />
      )}
    />
  );
}
```

## Roku limits

The wrapper resolves the list’s `style`. Rows, keys, windowing and
`getItemLayout` still belong to [FlatList](FlatList.md). Opacity alone
is a paint choice. It does not set the child’s `disabled` prop.

## Troubleshooting

If per-card effects are missing, put the animated style on a component
inside `renderItem`. If navigation fails after resizing the list, check
the measured viewport and row sizes before changing the animation.
