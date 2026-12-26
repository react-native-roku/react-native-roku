# Text

[Component reference](README.md) · [Source](../../src/react-native/primitives.ts) · [Tests](../../src/react-native/textEllipsis.test.ts)

Reserve a line for an episode title and keep runtime information on a
separate line. Compare the longest localized title with a short one.

```tsx
import { Text, View } from "react-native";

export default function EpisodeLabel() {
  return (
    <View style={{ width: 300, padding: 12 }}>
      <Text numberOfLines={1} ellipsizeMode="tail" style={{ fontSize: 24 }}>
        Exploring the northern coast at sunrise
      </Text>
      <Text>
        <Text style={{ fontWeight: "700" }}>Episode 3</Text> · 42 minutes
      </Text>
    </View>
  );
}
```

## Roku limits

- For [plain text layout](../../src/layout/textLayout.ts), `head` and
  `middle` apply to a single line. Multi-line truncation uses the tail
  unless you choose `clip`. The default line limit is zero (unlimited).
- Keep [mixed paragraphs](../../src/layout/inlineParagraph.ts) within
  64 styled runs, 512 lines and 32,768 code points. Split long content
  across paragraphs. Mixed runs can lose letter spacing and shadows.
- A top-level `Text` with `onPress` or `onLongPress` can take focus.
  Nested text cannot be an independent remote target. Use separate
  [Pressable](Pressable.md) controls for inline actions.

## Troubleshooting

For a missing ellipsis, check the available width and `numberOfLines`.
If wrapping differs from the design, verify the packaged font and weight
in [font setup](../getting-started.md#test-a-specific-archive). Check
actual glyphs and line breaks on the device.
