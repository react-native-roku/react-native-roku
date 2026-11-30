import { memo } from "react";
import { Image, Text, View } from "react-native";
import type { Item } from "./data";
import { colors, size } from "./theme";

/** Follows focus: the card that has focus decides what the hero shows. */
export const Hero = memo(function Hero({ item, width }: { item: Item; width: number }) {
  return (
    <View nativeID="hero" style={{ width, height: size.heroHeight, backgroundColor: colors.panel }}>
      <Image
        source={item.backdrop}
        resizeMode="cover"
        style={{ position: "absolute", left: 0, top: 0, width, height: size.heroHeight }}
      />
      <View style={{ position: "absolute", left: 40, top: 70, width: 1000 }}>
        {/* A fixed box holding one fixed-width title, as a title that moves with focus needs. */}
        <View style={{ width: 1000, height: 112 }}>
          <Text
            nativeID="hero-title"
            numberOfLines={2}
            style={{
              width: 1000,
              fontSize: 48,
              lineHeight: 56,
              fontWeight: "bold",
              color: colors.text,
            }}
          >
            {item.title}
          </Text>
        </View>
        <Text
          style={{
            marginTop: 8,
            fontSize: 20,
            letterSpacing: 4,
            color: colors.accent,
          }}
        >
          {item.subtitle.toUpperCase()}
          {" · 新作 🎬"}
        </Text>
        <Text
          numberOfLines={3}
          style={{ marginTop: 14, width: 900, fontSize: 24, lineHeight: 32, color: colors.muted }}
        >
          {item.synopsis}
        </Text>
      </View>
    </View>
  );
});
