# Animated.View

[Component reference](README.md) · [Source](../../src/animation/legacyAnimated.ts) · [Tests](../../src/animation/legacyAnimated.test.ts)

Slide a marker between two program categories. Select changes the
category. Cleanup stops any pending animation when the target changes.

```tsx
import { useEffect, useState } from "react";
import { Animated, Button, View, useAnimatedValue } from "react-native";

export default function Categories() {
  const [index, setIndex] = useState(0);
  const x = useAnimatedValue(0);
  useEffect(() => {
    const move = Animated.timing(x, { toValue: index * 180, duration: 180 });
    move.start();
    return () => move.stop();
  }, [index, x]);
  return (
    <View style={{ backgroundColor: "#162236" }}>
      <View style={{ flexDirection: "row" }}>
        {["Movies", "Shows"].map((title, i) => (
          <View key={title} style={{ width: 180 }}>
            <Button title={title} onPress={() => setIndex(i)} />
          </View>
        ))}
      </View>
      <Animated.View
        style={{ width: 180, height: 6, backgroundColor: "white", transform: [{ translateX: x }] }}
      />
    </View>
  );
}
```

## Roku limits

Roku resolves animated nodes inside `style` on the JavaScript thread.
The wrapper passes other props through. `useNativeDriver` does not move
work to a separate thread. Look for `RNR_JS_ANIMATION_DRIVER` in
development. `Animated.timing` defaults to 500 ms. A scalar timing
target must be a number. Passing another animated value as `toValue`
fails with `C06_ANIMATION_CONFIG` when the animation starts.

## Troubleshooting

If a move restarts on each render, keep one value with
[`useAnimatedValue`](../../src/react-native/useAnimatedValue.ts).
The hook reads the initial value only when it creates the value.
Changing that argument later will not move the marker. Stop the
previous animation in cleanup. Check the `finished` flag on a completion
callback before treating a canceled transition as complete.

To drive two styles from one value, [interpolate](../../src/animation/interpolation.ts)
the second style as in the [scroll marker](Animated.ScrollView.md).
For `C06_INTERPOLATE`, check that both ranges have the same length,
with at least two entries and a nondecreasing numeric input range.
Use consistent units such as `"0deg"` and `"90deg"`. Mixing degrees
and radians in one output range fails. By default values extend past
the range. Use `extrapolate: "clamp"` to stop at the endpoints.
