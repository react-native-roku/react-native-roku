# Keep the focused item in view

[App.tsx](App.tsx) switches from a shelf to a grid to a list on Select.
Each layout uses the same `viewport` ID. The controls change color on
focus and expose the current mode and a zero-based index, such as
`grid-7`. Select on a list row returns to the shelf.

The [Expo template](package.template.json) uses react-native-tvos 0.86
and only defines `start`. To try this with the Roku package, copy
`App.tsx` to `src/App.tsx` in a [matching starter](../../docs/getting-started.md#create-and-run)
and set `entry` to `src/App.tsx`. To test the fixture inside the renderer
checkout, use the host test below.

## Follow the remote

The [journey](journeys.json) checks which control is focused after each
key. Watch the edges of the viewport as well. A control can have the
right ID and still be partly outside the visible area.

1. **Shelf.** Press Right four times. Card 4 starts at 400. Centering a
   100-wide card in the 300-wide viewport gives a horizontal scroll
   offset of 300. Press Left once, then Select.
2. **Grid.** Press Right once and Down three times. Expect `grid-1`,
   `grid-4`, `grid-7` and `grid-10`. The grid fits two rows of three.
   Item 10 lies in row 3, which starts at 240 and is 80 units high.
   To align its bottom with the viewport, scroll to `240 + 80 - 160 = 160`.
   Press Up once. Check that `grid-7` is visible without scrolling again,
   then press Select.
3. **List.** Press Down twelve times, then Up once. Expect `list-11`.
   Rows alternate between heights of 50 and 70. Each pair takes 120.
   The top of row 12 is 720. To show its bottom at 132 in a viewport of
   140 with an 8-unit bottom inset, scroll to `720 + 50 - 132 = 638`.

These are layout calculations. The [recording host test](../../src/react-native/focusScrollExample.test.ts)
supplies focus directly, switches layouts from cards 4 and 10 and goes
two rows further in the list. It checks offsets of 300, 160 and 758.
Run it from the repository root.

```sh
pnpm exec vitest run src/react-native/focusScrollExample.test.ts
```

## If a move goes wrong

- If switching from grid to list throws `C05_LIST_COLUMNS_CHANGE`, give
  each [FlatList](../../docs/components/FlatList.md) a different React
  `key`. The fixture uses `"grid"` and `"list"` to remount the list when
  the column count changes.
- If the first render throws `C05_LIST_COLUMNS`, fix the value of
  `numColumns`. Use a positive safe integer. Omit it for a single column.
- If grid rows jump too far, check the index used in `getItemLayout`.
  It receives a row number. `renderItem` receives an item index.
- If a target stops short of center, check the available scroll range.
  [ScrollView](../../docs/components/ScrollView.md) clamps the offset at
  each end. For example, there is no space before the first shelf card
  to center it.
