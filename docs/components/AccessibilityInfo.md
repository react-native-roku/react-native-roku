# AccessibilityInfo

[Component reference](README.md) · [Source](../../src/react-native/environment.ts) · [Tests](../../src/react-native/systemAndInsets.test.ts)

A viewer should be able to read the guide without waiting for a slide
animation. Start with motion reduced, read the preference and follow
changes. If the first read finishes after a change event, keep the
newer choice.

```tsx
import { useEffect, useState } from "react";
import { AccessibilityInfo, Button, Modal, Text, View } from "react-native";

export default function Guide() {
  const [reduced, setReduced] = useState(true);
  const [visible, show] = useState(false);
  useEffect(() => {
    let initial = true;
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", (value) => {
      initial = false;
      setReduced(value);
    });
    void AccessibilityInfo.isReduceMotionEnabled().then((value) => {
      if (initial) setReduced(value);
    });
    return () => {
      initial = false;
      subscription.remove();
    };
  }, []);
  return (
    <View>
      <Button title="Program guide" onPress={() => show(true)} />
      <Modal
        visible={visible}
        animationType={reduced ? "none" : "slide"}
        backdropColor="#182337"
        onRequestClose={() => show(false)}
      >
        <Text style={{ color: "white", fontSize: 32 }}>News starts at six</Text>
        <Button title="Close" hasTVPreferredFocus onPress={() => show(false)} />
      </Modal>
    </View>
  );
}
```

## Roku limits

- The React Native layer defaults to reduced motion and no screen
  reader when the host has no corresponding fact. `C25_PREFERENCE_PENDING`
  identifies this fallback. The underlying [system store](../../src/react-native/NativeSystemState.ts)
  rejects its preference queries when the fact is missing.
- The supported preference events are `reduceMotionChanged` and
  `screenReaderChanged`. `isAccessibilityServiceEnabled()` uses the
  screen reader setting. `getRecommendedTimeoutMillis` returns the
  supplied timeout unchanged.
- An announcement needs a host announcement capability. Without it,
  `announceForAccessibility` speaks nothing and warns in development
  (`C25_ANNOUNCE`). The same code can signal an unsupported priority.
  `announceForAccessibilityWithOptions` passes `queue` to the host
  but uses the default priority even if you request `low` or `high`.
  Provide visible status text too. For focus requests see
  [findNodeHandle](findNodeHandle.md).

## Troubleshooting

If the panel opens immediately on the TV but slides in the preview,
check the preference first. The [Canvas preview](../../build/project.mjs)
starts with reduced motion set to false. The missing-value fallback on
the device can choose the opposite. Test the dialog with both Back and
the Close button.

The default browser preview starts with `screenReader: false`. Check
actual speech on a Roku with Audio Guide enabled. In the
[starter counter](../../examples/hello-roku/src/App.tsx), focus the button
and press Select twice. Its label stays “Increase count” while
`accessibilityValue.now` changes. If the spoken value stays fixed,
look for `aria-valuetext` or `accessibilityValue.text`. The
[speech formatter](../../src/react-native/accessibility.ts) prefers
text to the number.

For a message away from the focused control, try the
[guide refresh example](RefreshControl.md). A polite live region
queues a changed status. An assertive region requests interruption.
The live region check skips the focused control, which already has
its own focus announcements.
