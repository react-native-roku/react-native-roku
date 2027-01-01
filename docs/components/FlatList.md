# FlatList

[Component reference](README.md) · [Source](../../src/react-native/flatList.ts) · [Tests](../../src/react-native/flatListColumns.test.ts)

A horizontal episode shelf needs a bounded viewport and predictable card
widths. Use the same width for the card and its layout calculation. Select
an episode, move several cards and check that the selection stays put.

```tsx
import { useState } from "react";
import { FlatList, Pressable, Text, View } from "react-native";

const episodes = Array.from({ length: 40 }, (_, i) => "Episode " + (i + 1));
const halfVisible = { itemVisiblePercentThreshold: 50 };

export default function Episodes() {
  const [selection, setSelection] = useState("Choose an episode");
  const [visible, setVisible] = useState(0);
  return (
    <View>
      <Text style={{ color: "white" }}>{selection + " · Cards in view: " + visible}</Text>
      <FlatList
        horizontal
        style={{ height: 100, width: 600 }}
        data={episodes}
        viewabilityConfig={halfVisible}
        onViewableItemsChanged={({ viewableItems }) => setVisible(viewableItems.length)}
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
- `initialScrollIndex` applies once per mount. A negative, fractional or
  unsafe index throws `C05_LIST_INDEX`. A positive safe integer beyond
  the rows of a nonempty list, or one supplied without `getItemLayout`,
  starts at the top with `C05_LIST_INITIAL_LAYOUT` in development.
- `scrollToIndex` throws `C05_LIST_INDEX` for an out-of-range or
  fractional row. For an existing row beyond measured geometry it
  calls `onScrollToIndexFailed` if supplied. Measure more rows before
  retrying. `scrollToItem` searches for the item itself. For objects,
  pass the instance from the data array. A missing item does nothing.
- Native groups in the retained window stay mounted even with
  `removeClippedSubviews`. Keep selection above the list so it survives
  row removal. For a complete grid see [Catalog](../../examples/hello-roku/src/Catalog.tsx).
- Keep the viewability settings stable. Changing the configuration or
  switching between a callback and no callback for `onViewableItemsChanged`
  requires a new list `key` (`C05_LIST_VIEWABILITY_CHANGE`).
  The counter includes a card when at least half its width is in the
  list viewport. It doesn't tell you whether another view covers it.
  Use the two separate props above in TypeScript. The runtime reads
  the first pair in `viewabilityConfigCallbackPairs`, but `FlatListProps`
  omits that field.

## Troubleshooting

### Load more episodes

Add `onEndReached` to the shelf above. The 40 cards span 8,000 units.
The default threshold is two viewport widths, or 1,200 units here.
At horizontal offset 6,200 the distance from the right edge is
`8000 - 600 - 6200 = 1200`, so the callback can already run. Set
`onEndReachedThreshold={0.5}` to wait until 300 units remain.
With only eight cards, the default can trigger on the first layout.
Without declared lengths the last card must be measured first.

Guard against loading the same page twice. A change in content length
can trigger another call while the viewer is still near the end.
Moving away beyond the threshold and coming back can also trigger it.
If the request fails, offer a Retry button. Staying at the edge with
unchanged content won't retry the request.

In development, `C05_LIST_EDGE_CALLBACK` means a start or end callback
threw or returned a rejected promise. `C05_LIST_VIEWABILITY_CALLBACK`
means the same for a viewability callback. Both warn once and allow
later notifications. Neither replays the missed work.

### Return to a card after opening details

Try the four-column [starter catalog](../../examples/hello-roku/src/Catalog.tsx).
From card 1 press Right twice, then Down seven times. The second card
is disabled. Expect `32 of 72`, item index 31 and row index 7.

The row starts at `7 × 200 = 1400`. To reveal the entire row at the
bottom of the 680-unit viewport, the grid requests `1400 + 200 - 680 = 920`.
Opening the route saves the card and the current offset in the parent.
On return, `initialScrollIndex` brings the right row into the render
window. The explicit `scrollToOffset` in `onLayout` restores the saved
position and supersedes a pending initial scroll.

Check that Back restores the same card at the same screen position.
If the old card steals focus as it reappears later, clear its
`hasTVPreferredFocus` request after its first `onFocus`. The starter
does this with `restoreFocus`.

### Diagnose grid errors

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
