# Animated.FlatList

[Component reference](README.md) · [Source](../../src/animation/legacyAnimated.ts) · [Tests](../../src/animation/legacyAnimated.test.ts)

Dim the station list during a retune. Disable each station separately
while it is unavailable. Keep an action such as Back outside the list
so the viewer can leave during a slow tune.

```tsx
import { useEffect } from "react";
import { Animated, Button, useAnimatedValue } from "react-native";

type Props = { busy: boolean; pick: (item: string) => void };
const stations = ["News", "Classical", "Jazz"];

export default function Stations({ busy, pick }: Props) {
  const opacity = useAnimatedValue(busy ? 0.5 : 1);
  useEffect(() => {
    const fade = Animated.timing(opacity, { toValue: busy ? 0.5 : 1, duration: 160 });
    fade.start();
    return () => fade.stop();
  }, [busy, opacity]);
  return (
    <Animated.FlatList
      data={stations}
      keyExtractor={(station) => station}
      style={{ height: 240, opacity }}
      renderItem={({ item }) => (
        <Button
          title={item}
          accessibilityLabel={"Tune to " + item}
          disabled={busy}
          onPress={() => pick(item)}
        />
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
