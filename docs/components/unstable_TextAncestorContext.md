# unstable_TextAncestorContext

[Component reference](README.md) · [Source](../../src/react-native/platformOnly.ts) · [Tests](../../src/react-native/platformOnly.test.ts)

A label reused inline and on its own can omit its outer container
when it is already in a paragraph. Here the same rating appears in
the program heading and as a separate badge.

```tsx
import { useContext } from "react";
import { Text, View, unstable_TextAncestorContext as InText } from "react-native";

function Rating() {
  const inline = useContext(InText);
  const label = <Text style={{ fontWeight: "700" }}>PG</Text>;
  if (inline) return label;
  return <View style={{ padding: 8, borderWidth: 1 }}>{label}</View>;
}

export default function Program() {
  return (
    <View>
      <Text>
        Family film · <Rating />
      </Text>
      <Rating />
    </View>
  );
}
```

## Roku limits

The boolean context defaults to false. The renderer provides true
around inline children of [Text](Text.md). It carries no style,
layout or focus information. Do not set this context to simulate a
text parent.

## Troubleshooting

For a badge that fails inside a title, reduce it to a nested text
run. Move the badge container and any focusable controls outside
the paragraph. See [the provider](../../src/react-native/primitives.ts).
