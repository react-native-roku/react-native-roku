# SectionList

[Component reference](README.md) · [Source](../../src/react-native/sectionList.ts) · [Tests](../../src/react-native/sectionList.test.ts)

Group broadcasts by day. Keep the day in the selection so a repeated
program title still identifies the right showing.

```tsx
import { useState } from "react";
import { Button, SectionList, Text, View } from "react-native";

const days = [
  { key: "Today", data: ["News", "Weather"] },
  { key: "Tomorrow", data: ["News", "Sport"] },
];

export default function Schedule() {
  const [choice, setChoice] = useState("Choose a broadcast");
  return (
    <View>
      <Text>{choice}</Text>
      <SectionList<string, { key: string }>
        style={{ height: 300, backgroundColor: "#152236" }}
        sections={days}
        keyExtractor={(title) => title}
        renderSectionHeader={({ section }) => (
          <Text style={{ color: "white" }}>{section.key}</Text>
        )}
        renderItem={({ item, section }) => (
          <Button title={item} onPress={() => setChoice(section.key + " · " + item)} />
        )}
      />
    </View>
  );
}
```

## Roku limits

Roku flattens the sections into [FlatList](FlatList.md) rows.
A section can override `renderItem` and `keyExtractor`. Supply a renderer
for every item, either locally or on the list. Headers scroll away.
Sticky headers, inverted order and pull to refresh are unavailable.

The `renderItem` index starts at zero within each section. For
`scrollToLocation`, `itemIndex: 0` is the header and 1 is the first
item. `getItemLayout` counts both a header and a footer slot per section
even if you omit their renderers.

## Troubleshooting

If jumping to a show lands a row early, check which index you are using.
If analytics count a header as a program, filter viewability tokens
whose `index` is `null`. Replace the sections array after regrouping
items so the wrapper rebuilds its rows.
