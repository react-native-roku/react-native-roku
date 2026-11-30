import { memo } from "react";
import { Image, Pressable, Text, View } from "react-native";
import type { Item } from "./data";
import { registerFocusable } from "./focusRegistry";
import { colors, size } from "./theme";

type CardProps = {
  /** Also the control's `nativeID`, for example `card:1:3`. */
  readonly id: string;
  readonly item: Item;
  readonly onFocusItem?: (item: Item) => void;
  readonly onOpen: (item: Item, from: string) => void;
  /** Move a title elsewhere on the screen with focus (see tv-focus-performance.md). */
  readonly heroLabel?: boolean;
  /** Ask for focus when mounted (the first card of Home, until focus has been there once). */
  readonly preferred?: boolean;
};

/**
 * A rounded card: artwork and a title inside a clipped, rounded panel, with a
 * focus ring that is always laid out and only changes opacity. The Pressable
 * itself changes only its scale, so a move onto it can be drawn before React
 * renders.
 */
export const Card = memo(function Card({
  id,
  item,
  onFocusItem,
  onOpen,
  heroLabel,
  preferred,
}: CardProps) {
  const ring = `ring:${id}`;
  return (
    <Pressable
      ref={(handle) => registerFocusable(id, handle)}
      nativeID={id}
      hasTVPreferredFocus={preferred}
      accessibilityRole="button"
      accessibilityLabel={item.title}
      tvFocusPresentation={{
        presence: { nativeID: ring, opacity: { focused: 1, resting: 0 } },
        ...(heroLabel ? { label: { nativeID: "hero-title", text: item.title } } : {}),
      }}
      onFocus={() => onFocusItem?.(item)}
      onPress={() => onOpen(item, id)}
      style={({ focused }) => ({
        width: size.cardWidth,
        height: size.cardHeight,
        marginRight: size.cardGap,
        transform: [{ scale: focused ? 1.06 : 1 }],
      })}
    >
      {({ focused }) => (
        <>
          <View
            style={{
              width: size.cardWidth,
              height: size.cardHeight,
              borderRadius: size.radius,
              overflow: "hidden",
              backgroundColor: colors.card,
            }}
          >
            <Image
              source={item.art}
              resizeMode="cover"
              style={{ width: size.cardWidth, height: 146 }}
            />
            <View style={{ padding: 12 }}>
              <Text numberOfLines={2} style={{ fontSize: 22, lineHeight: 28, color: colors.text }}>
                {item.title}
              </Text>
            </View>
          </View>
          <View
            nativeID={ring}
            pointerEvents="none"
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              width: size.cardWidth,
              height: size.cardHeight,
              borderRadius: size.radius,
              borderWidth: 4,
              borderColor: colors.accent,
              opacity: focused ? 1 : 0,
            }}
          />
        </>
      )}
    </Pressable>
  );
});
