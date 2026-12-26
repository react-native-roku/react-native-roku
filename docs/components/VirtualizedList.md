# VirtualizedList

[Component reference](README.md) · [Source](../../src/react-native/virtualizedList.ts) · [Tests](../../src/react-native/virtualizedList.test.ts)

A guide can store a starting channel and count instead of an array.
The accessors below turn that range into selectable channel numbers.

```tsx
import { useState } from "react";
import { Button, Text, View, VirtualizedList } from "react-native";

const range = { first: 100, count: 30 };

export default function ChannelGuide() {
  const [channel, setChannel] = useState(range.first);
  return (
    <View>
      <Text>Tuned to {channel}</Text>
      <VirtualizedList<number, typeof range>
        style={{ height: 240, backgroundColor: "#162336" }}
        data={range}
        getItemCount={(data) => data.count}
        getItem={(data, index) => data.first + index}
        keyExtractor={String}
        renderItem={({ item }) => <Button title={String(item)} onPress={() => setChannel(item)} />}
      />
    </View>
  );
}
```

## Roku limits

`getItemCount` must return a nonnegative safe integer. Roku reads every
item through `getItem` to create an array, then [FlatList](FlatList.md)
windows the rendered rows. The array is recomputed when data identity,
count or `extraData` changes. `inverted` leaves the original order.
Multi-column props are absent from this wrapper.

## Troubleshooting

If the first render stalls, inspect the work done by `getItem`. Pass a
plain array to `FlatList` when you already have one. If a mutable collection
looks stale, replace it or update `extraData`. Changing only the accessor
function does not invalidate the array.
