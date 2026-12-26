# SectionList

[Component reference](README.md) · [Source](../../src/react-native/sectionList.ts) · [Tests](../../src/react-native/sectionList.test.ts)

Group broadcasts by day. Keep the day in the selection so a repeated
program title still identifies the right showing.

```tsx
import { useState } from "react";
import { Button, SectionList, Text, View } from "react-native";

const days = [
  { key: "Today", data: ["18:00 News", "20:00 News"] },
  { key: "Tomorrow", data: ["18:00 News", "20:00 Sport"] },
];
const label = { color: "white", fontSize: 24 };

export default function Schedule() {
  const [choice, setChoice] = useState("Choose a broadcast");
  return (
    <View>
      <Text style={label}>{choice}</Text>
      <SectionList<string, { key: string }>
        style={{ height: 300, backgroundColor: "#152236" }}
        sections={days}
        keyExtractor={(showing) => showing}
        renderSectionHeader={({ section }) => <Text style={label}>{section.key}</Text>}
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
A row key combines the section key with the extracted item key. The
same `18:00 News` works on different days. For a schedule with multiple
channels at the same time, use a unique showing ID within each day.
A section can override `renderItem` and `keyExtractor`. Supply a renderer
for every item, either locally or on the list. Headers scroll away.
Sticky headers, inverted order and pull to refresh are unavailable.

## Jump to tomorrow's news

Today's header and two programs take up rows 0–2. Tomorrow's header
is row 3. Here is how to address tomorrow's `18:00 News`.

- `renderItem` receives `index: 0` for the first program of the day.
- Call `scrollToLocation({ sectionIndex: 1, itemIndex: 1 })` on the list
  ref. Slot 0 in each section is its header.
- `initialScrollIndex` is `4` counting the flattened rows.
- `getItemLayout` receives `index: 5` because it also counts Today's
  omitted footer at slot 3.

To start partway down a longer schedule, provide `getItemLayout` with
accurate lengths and offsets before setting a nonzero `initialScrollIndex`.
Include the height of each header and any separator spacing in the offset
of the next program. The omitted footer takes no space. If the whole
schedule fits on screen, a jump may leave the scroll position unchanged.

## Troubleshooting

If jumping to a show lands a row early, check which index you are using.
When filtering out shows, choose a section that still has a row. An
empty section without header or footer renderers can land on another
day. `C05_LIST_INDEX` means the section or slot is invalid or the whole
list has no rows.

If analytics count a header as a program, filter viewability tokens
whose `index` is `null`. Only the first viewability pair runs. Replace
the sections array after regrouping items or changing how you extract
keys so the wrapper rebuilds its rows.
