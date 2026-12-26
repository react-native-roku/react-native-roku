# Appearance

[Component reference](README.md) · [Source](../../src/react-native/environment.ts) · [Tests](../../src/react-native/systemAndInsets.test.ts)

Let the viewer switch between light and dark reading backgrounds.
Offer a way to return to the channel default. This example applies the
override to the shared appearance store, so other screens that call
`useColorScheme` see the same choice.

```tsx
import { Appearance, Button, Text, View, useColorScheme } from "react-native";

export default function ReadingMode() {
  const scheme = useColorScheme();
  const light = scheme === "light";
  return (
    <View style={{ padding: 48, backgroundColor: light ? "#f8fafc" : "#122336" }}>
      <Text style={{ fontSize: 36, color: light ? "#122336" : "#f8fafc" }}>
        Tonight on the coast
      </Text>
      <View style={{ backgroundColor: "#16263a", padding: 16 }}>
        <Button title="Light" onPress={() => Appearance.setColorScheme("light")} />
        <Button title="Dark" onPress={() => Appearance.setColorScheme("dark")} />
        <Button title="Automatic" onPress={() => Appearance.setColorScheme("auto")} />
      </View>
    </View>
  );
}
```

## Roku limits

The [system store](../../src/react-native/NativeSystemState.ts) uses
the app override first, then the reported scheme, then the configured
`colorDefaults` value. Without any of these the result is `null`. The
example chooses its dark palette in that case.

`Appearance.setColorScheme("auto")` clears the override. It cannot add a
device preference. The change listener receives `{ colorScheme }` only
when the effective value changes. `useColorScheme()` subscribes for
the lifetime of the component.

## Troubleshooting

If Automatic looks the same as Dark, check the reported value and
[project defaults](../getting-started.md). The build can supply a dark
drawing background even when the hook returns `null`. Set the background
and text color together when changing the palette. If other screens
should keep their own colors, store a local choice in React state.
