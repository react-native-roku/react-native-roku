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
- Without letter spacing or shadows on the outer `Text`, nested styles
  on one line use a [native mixed label](../../src/layout/nativeNodeFields.ts)
  with wrapping off and `…` as its ellipsis. For wrapped mixed labels,
  the [paragraph layout](../../src/layout/inlineParagraph.ts) adds a tail
  ellipsis in the last retained style. Neither honors `clip`, `head` or
  `middle`. Mixed runs can lose letter spacing and shadows.
- A top-level `Text` with `onPress` or `onLongPress` can take focus.
  Nested text cannot be an independent remote target. Use separate
  [Pressable](Pressable.md) controls for inline actions.

## Troubleshooting

For a missing ellipsis, check the available width and `numberOfLines`.
If wrapping differs from the design, verify the packaged font and weight
in [text fidelity](../getting-started.md#text-fidelity). Check
actual glyphs and line breaks on the device.

If the episode number loses its bold face, remove `letterSpacing`,
`textShadowColor` and `textShadowRadius` from the outer `Text` and try
again. With a raster provider those styles can request a [mixed bitmap](../../src/graphics/inlineRaster.ts)
even with `numberOfLines={1}`. The runs must fit one line
(`C04_INLINE_WRAP`) with compatible bitmap geometry and no visible
shadow (`C04_INLINE_RASTER`). If drawing fails twice, look for
`C04_TEXT_RASTER` in development and a plain label in place of the spans.

For a long synopsis, distinguish the three wrapped paragraph errors.
`C04_INLINE_RUNS` means more than 64 runs, even if many have the
same color. `C04_INLINE_SIZE` means more than 32,768 code points.
Both checks precede truncation. Split the source into paragraphs.
For `C04_INLINE_LINES` (over 512 lines), a short `numberOfLines` preview
can also help. Offer the rest on a separate screen.

If a playback clock shifts as the digits change, set
`fontVariant: ["tabular-nums"]` on the time and include
`"variants": ["tabular-nums"]` under `fonts` in `roku.config.json`.
Rebuild the channel. A `C04_FONT_VARIANT_ASSET` warning means the
selected face lacks its packaged tabular version. `C04_FONT_VARIANT`
can mean the style used a string instead of an array. In both cases
[FontResources](../../src/layout/FontResources.ts) uses the plain face.
