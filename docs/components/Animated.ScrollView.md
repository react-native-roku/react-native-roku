# Animated.ScrollView

[Component reference](README.md) · [Source](../../src/animation/legacyAnimated.ts) · [Tests](../../src/animation/legacyAnimated.test.ts)

Slide a marker with the horizontal position of a short options strip.
Two buttons fit at once. Moving from Films to Series can leave the
marker still because both buttons are already visible.

```tsx
import { Animated, Button, View, useAnimatedValue } from "react-native";

export default function Options({ pick }: { pick: (name: string) => void }) {
  const x = useAnimatedValue(0);
  const marker = x.interpolate({
    inputRange: [0, 360],
    outputRange: [0, 180],
    extrapolate: "clamp",
  });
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
          transform: [{ translateX: marker }],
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

The four 180-unit items span 720 units. Subtract the 360-unit viewport
to get 360 units of scroll. The marker has only `360 - 180 = 180` units
of travel. At an offset of 180 it moves 90. If you change these sizes,
update both ranges or derive them from the measured frames.

## Troubleshooting

For a stationary marker, check that the content overflows and that the
mapped key matches the axis. Check `nativeEvent.contentOffset.x` when
moving to Music or Live. Mapping a missing or nonnumeric value throws
`C06_ANIMATED_EVENT` inside the handler. The [scroll observer](../../src/react-native/scrollView.ts)
catches callback errors, so you may only see `C05_SCROLL_CALLBACK` in
development. The mapping runs before the optional event listener.
