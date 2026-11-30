import { memo } from "react";
import { FlatList, Text, View, type TVFocusScrollTarget } from "react-native";
import { Card } from "./Card";
import type { Item } from "./data";
import { colors, size } from "./theme";

const step = size.cardWidth + size.cardGap;
const inset = 40;

/** Keep the focused card a little in from the start of the row. */
const planRow = ({ start, viewport }: TVFocusScrollTarget) => Math.max(0, start - viewport * 0.06);

type RowProps = {
  readonly title: string;
  /** The row's position; card ids are `<prefix>:<row>:<column>`. */
  readonly prefix: string;
  readonly row: number;
  readonly items: readonly Item[];
  readonly onFocusItem?: (item: Item) => void;
  readonly onOpen: (item: Item, from: string) => void;
  readonly heroLabel?: boolean;
  readonly width: number;
  /** The card at this column asks for focus when mounted. */
  readonly preferredColumn?: number;
};

export const Row = memo(function Row({
  title,
  prefix,
  row,
  items,
  onFocusItem,
  onOpen,
  heroLabel,
  width,
  preferredColumn,
}: RowProps) {
  return (
    <View nativeID={`row:${prefix}:${row}`} style={{ width, height: size.rowHeight }}>
      <Text
        style={{
          marginLeft: inset,
          height: 44,
          fontSize: 22,
          lineHeight: 32,
          fontWeight: "bold",
          letterSpacing: 3,
          color: colors.muted,
        }}
      >
        {title.toUpperCase()}
      </Text>
      <FlatList
        horizontal
        data={items}
        keyExtractor={(item) => item.id}
        style={{ width, height: size.cardHeight + 38, flexGrow: 0 }}
        contentContainerStyle={{ paddingLeft: inset, paddingTop: 14, paddingRight: inset }}
        getItemLayout={(_, index) => ({ index, length: step, offset: inset + index * step })}
        initialNumToRender={8}
        windowSize={5}
        showsHorizontalScrollIndicator={false}
        tvFocusScrollPlan={planRow}
        renderItem={({ item, index }) => (
          <Card
            id={`${prefix}:${row}:${index}`}
            item={item}
            onFocusItem={onFocusItem}
            onOpen={onOpen}
            heroLabel={heroLabel}
            preferred={index === preferredColumn}
          />
        )}
      />
    </View>
  );
});
