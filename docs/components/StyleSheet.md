# StyleSheet

[Component reference](README.md) · [Source](../../src/react-native/styleSheet.ts) · [Tests](../../src/react-native/styleSheet.test.ts)

Select a station to save it, then move focus to its neighbor. The
background follows focus. The saved label stays with the station.

```tsx
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

const styles = StyleSheet.create({
  tile: { width: 280, padding: 24, marginRight: 12, backgroundColor: "#223249" },
  focus: { backgroundColor: "#2253ad" },
  label: { color: "white", fontSize: 24 },
});

function Station({ name }: { name: string }) {
  const [saved, setSaved] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name}
      aria-pressed={saved}
      onPress={() => setSaved((value) => !value)}
      style={({ focused }) => [styles.tile, focused && styles.focus]}
    >
      <Text style={styles.label}>{saved ? name + " · Saved" : name}</Text>
    </Pressable>
  );
}

export default function Favorites() {
  return (
    <View style={{ flexDirection: "row" }}>
      <Station name="News" />
      <Station name="Weather" />
    </View>
  );
}
```

## Roku limits

- `create` returns the supplied object. `compose(a, b)` builds a pair.
  `flatten` merges nested arrays from left to right. Later properties
  replace earlier ones, including a whole `transform` array. A single
  object passes through by reference. Treat it as read-only.
- `false`, `null`, `undefined`, `0` and `""` contribute no styles.
  `hairlineWidth` is 1. Both absolute fill helpers are frozen objects
  with all four offsets set to zero.
- Custom preprocessors are ignored by default. Convert design tokens
  to supported values before passing styles to the component.

## Troubleshooting

A nonzero numeric style ID throws `C05_STYLE` because there is no
registry to resolve it. The same code warns in development for
`setStyleAttributePreprocessor`. Check which call produced it.

If a color disappears, try a literal like `"#2253ad"`. The built-in
color converter falls back to transparent for an unrecognized value
and warns with `C05_COLOR` in development.
