# FlatList

[Component reference](README.md) · [Source](../../src/react-native/flatList.ts) · [Tests](../../src/react-native/flatListColumns.test.ts)

A horizontal episode shelf needs a bounded viewport and predictable card
widths. Use the same width for the card and its layout calculation. Select
an episode, move several cards and check that the selection stays put.

```tsx
import { useState } from "react";
import { FlatList, Pressable, Text, View } from "react-native";

const episodes = Array.from({ length: 40 }, (_, i) => "Episode " + (i + 1));

export default function Episodes() {
  const [selection, setSelection] = useState("Choose an episode");
  return (
    <View>
      <Text>{selection}</Text>
      <FlatList
        horizontal
        style={{ height: 100, width: 600 }}
        data={episodes}
        keyExtractor={(title) => title}
        getItemLayout={(_, index) => ({ length: 200, offset: index * 200, index })}
        renderItem={({ item }) => (
          <Pressable
            onPress={() => setSelection(item)}
            style={({ focused }) => ({
              width: 200,
              height: 100,
              padding: 16,
              backgroundColor: focused ? "#2456ad" : "#202938",
            })}
          >
            <Text style={{ color: "white" }}>{item}</Text>
          </Pressable>
        )}
      />
    </View>
  );
}
```

## Roku limits

- For `numColumns` greater than one, use a vertical list of equal-height
  rows. Layout and scroll indices address rows. With three columns, item
  index 7 belongs to row 2. Remount with a new `key` to change axis or
  column count. `columnWrapperStyle` needs multiple columns.
- For a grid, `renderItem` and `keyExtractor` receive individual item
  indices. `getItemLayout` receives the original data and a **row** index.
  See [the three-column example](../../examples/focus-scroll) for offsets
  and a remote sequence that scrolls the grid.
- Supply `getItemLayout` for a nonzero `initialScrollIndex`. Without it
  the list starts at the beginning. `scrollToIndex` can call
  `onScrollToIndexFailed` for a target beyond measured rows. An
  out-of-range index throws `C05_LIST_INDEX`.
- Native groups in the retained window stay mounted even with
  `removeClippedSubviews`. Keep selection above the list so it survives
  row removal. For a complete grid see [Catalog](../../examples/hello-roku/src/Catalog.tsx).
- Keep the viewability settings stable. Changing the configuration or
  switching between a callback and no callback for `onViewableItemsChanged`
  requires a new list `key` (`C05_LIST_VIEWABILITY_CHANGE`).

## Troubleshooting

Check when the error happens. At mount, `C05_LIST_COLUMNS` means an
invalid count such as zero. `C05_LIST_AXIS` means a horizontal list was
given multiple columns. After mounting, `C05_LIST_COLUMNS_CHANGE` and
`C05_LIST_AXIS_CHANGE` mean a prop changed that requires a new list key.
The column check compares the supplied prop, so even switching from
omitted `numColumns` to an explicit `1` counts as a change.

For `C05_LIST_GEOMETRY` check lengths and offsets for finite, ordered,
non-overlapping [frames](../../src/react-native/flatListFrames.ts).
Include separator space in the stride. If rows change identity after a
prepend, use stable keys from the data. For a layout change, recompute
the geometry and check focus separately from scroll position.
