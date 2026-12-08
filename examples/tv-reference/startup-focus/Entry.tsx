import { useEffect, useState } from "react";
import { Image, Pressable, Text, TVFocusGuideView, View } from "react-native";
import logo from "../src/assets/avatar-1.png";
import { colors, size } from "../src/theme";

const tabs = ["Home", "Live TV", "Favorites", "Movies", "Series", "Guide", "Search", "Settings"];
const bodyStyle = { color: colors.text, fontSize: 22 } as const;

export default function StartupFocus() {
  const [hasNavigation, setHasNavigation] = useState(false);
  const [hasCatalog, setHasCatalog] = useState(false);
  useEffect(() => {
    const nav = setTimeout(() => setHasNavigation(true), 80);
    const catalog = setTimeout(() => setHasCatalog(true), 260);
    return () => {
      clearTimeout(nav);
      clearTimeout(catalog);
    };
  }, []);

  return (
    <View
      style={{
        width: size.width,
        height: size.height,
        padding: 60,
        gap: 52,
        backgroundColor: colors.background,
      }}
    >
      {hasNavigation ? (
        <>
          <View style={{ flexDirection: "row", gap: 10, alignItems: "center" }}>
            <Image source={logo} style={{ width: 64, height: 64, marginRight: 20 }} />
            {tabs.map((tab, index) => (
              <Pressable
                key={tab}
                nativeID={`startup:tab:${index}`}
                accessibilityRole="tab"
                accessibilityLabel={tab}
                accessibilityState={{ selected: index === 0 }}
                onPress={() => {}}
                style={({ focused }) => ({
                  width: 158,
                  height: 60,
                  padding: 12,
                  backgroundColor: focused ? colors.accentFill : colors.panel,
                })}
              >
                <Text style={{ ...bodyStyle, fontWeight: "700", letterSpacing: 0.6 }}>{tab}</Text>
              </Pressable>
            ))}
          </View>
          <TVFocusGuideView autoFocus style={{ flex: 1, alignItems: "flex-start", gap: 16 }}>
            <Text style={{ ...bodyStyle, fontSize: 44 }}>Browse the catalog</Text>
            {hasCatalog ? (
              <Pressable
                nativeID="startup:catalog"
                accessibilityLabel="Catalog"
                onPress={() => {}}
                style={({ focused }) => ({
                  padding: 18,
                  backgroundColor: focused ? colors.accentFill : colors.panel,
                })}
              >
                <Text style={bodyStyle}>Continue watching</Text>
              </Pressable>
            ) : null}
          </TVFocusGuideView>
        </>
      ) : (
        <Text style={bodyStyle}>Loading</Text>
      )}
    </View>
  );
}
