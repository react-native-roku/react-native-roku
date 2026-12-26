# Animated.ScrollView

[Component reference](README.md) · [Source](../../src/animation/legacyAnimated.ts) · [Tests](../../src/animation/legacyAnimated.test.ts)

Slide a marker with the horizontal position of a short options strip.
The mapping reads the scroll event rather than counting remote presses.

```tsx
import { Animated, Button, View, useAnimatedValue } from "react-native";

export default function Options({ pick }: { pick: (name: string) => void }) {
  const x = useAnimatedValue(0);
  return (
    <View style={{ width: 360, backgroundColor: "#162236" }}>
      <Animated.ScrollView
        horizontal
        style={{ height: 80 }}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { x } } }])}
      >
        {["Films", "Series", "Music", "Live"].map((name) => (
          <View key={name} style={{ width: 180 }}>
            <Button title={name} onPress={() => pick(name)} />
          </View>
        ))}
      </Animated.ScrollView>
      <Animated.View
        style={{
          width: 180,
          height: 4,
          backgroundColor: "white",
          transform: [{ translateX: Animated.multiply(x, 0.5) }],
        }}
      />
    </View>
  );
}
```

## Roku limits

`Animated.event` maps numbers into `Animated.Value` instances. It
runs as a JavaScript event handler. `Animated.attachNativeEvent` cannot
attach this mapping on Roku. The ordinary [ScrollView](ScrollView.md)
focus and viewport rules apply.

## Troubleshooting

For a stationary marker, check that the content overflows and that the
mapped key matches the axis. A missing or nonnumeric leaf can raise
`C06_ANIMATED_EVENT`. Check `nativeEvent.contentOffset` first.
