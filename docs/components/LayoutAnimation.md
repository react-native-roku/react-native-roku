# LayoutAnimation

[Component reference](README.md) · [Source](../../src/react-native/layoutAnimation.ts) · [Tests](../../src/react-native/layoutAnimation.warning.test.ts)

In a shared screen, expand a program summary on Select. Skip the
transition on TVs. Keep the button mounted so a second press can
collapse the summary without a focus move.

```tsx
import { useState } from "react";
import { LayoutAnimation, Platform, Pressable, Text, View } from "react-native";

export default function Tonight() {
  const [open, setOpen] = useState(false);
  function toggle() {
    if (!Platform.isTV) LayoutAnimation.easeInEaseOut();
    setOpen((value) => !value);
  }
  return (
    <View style={{ backgroundColor: "#172235" }}>
      <Pressable
        hasTVPreferredFocus
        accessibilityRole="button"
        aria-expanded={open}
        onPress={toggle}
        style={({ focused }) => ({
          padding: 20,
          backgroundColor: focused ? "#2557ac" : "#293853",
        })}
      >
        <Text style={{ color: "white" }}>{open ? "Hide summary" : "Show summary"}</Text>
      </Pressable>
      {open && <Text style={{ color: "white" }}>Night Sky · A tour of the winter stars</Text>}
    </View>
  );
}
```

## Roku limits

- `Platform.isTV` is true on Roku. The next layout applies on commit.
  `configureNext`, `easeInEaseOut`, `linear` and `spring` all leave it
  immediate. `setEnabled(true)` cannot enable a layout transition.
- By default a call schedules the supplied end callback once,
  asynchronously, without waiting for the requested duration. It
  ignores the failure callback. The end callback gives no information
  about when the viewer saw the change.

## Troubleshooting

`C32_PLATFORM_API` warns once in development when a transition is
requested. A throw or rejected promise from the end callback can
produce `C32_LAYOUT_ANIMATION_CALLBACK`. Handle errors inside that
callback. Keep state changes in the press handler so they work even
when the app skips the transition. For a moving indicator, animate a
value as in [Animated.View](Animated.View.md).
