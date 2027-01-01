# VirtualizedSectionList

[Component reference](README.md) · [Source](../../src/react-native/index.ts) · [Tests](../../src/react-native/sectionList.test.ts)

A shared screen that imports this name can keep it on Roku. Give each
season its own data array and use the section key in the action.

```tsx
import { useState } from "react";
import { Button, Text, View, VirtualizedSectionList } from "react-native";

const seasons = [
  { key: "Spring", data: ["Coast", "Hills"] },
  { key: "Autumn", data: ["Coast", "Valley"] },
];

export default function SeasonPicker() {
  const [title, setTitle] = useState("Choose an episode");
  return (
    <View>
      <Text>{title}</Text>
      <VirtualizedSectionList<string, { key: string }>
        sections={seasons}
        style={{ height: 240, backgroundColor: "#152236" }}
        renderItem={({ section, item }) => {
          const name = section.key + " · " + item;
          return <Button title={name} onPress={() => setTitle(name)} />;
        }}
      />
    </View>
  );
}
```

## Roku limits

The React Native entry exports [SectionList](SectionList.md) under
both names. The [implementation](../../src/react-native/sectionList.ts)
reads each section’s `data` array directly. It has no custom collection
accessors. Headers do not stick.

## Troubleshooting

If a shared collection uses `getItem` and `getItemCount`, convert each
section to an array or use [VirtualizedList](VirtualizedList.md) for a
single range. When scrolling by location, count the header slot even
for a section without a header renderer.
