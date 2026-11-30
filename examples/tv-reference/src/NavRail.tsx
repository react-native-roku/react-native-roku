import { memo } from "react";
import { Pressable, Text, View } from "react-native";
import { registerFocusable } from "./focusRegistry";
import { colors, size } from "./theme";

export type Route = "home" | "search" | "library" | "settings";
export const navItems: readonly { id: string; label: string; glyph: string }[] = [
  { id: "home", label: "Home", glyph: "H" },
  { id: "search", label: "Search", glyph: "S" },
  { id: "library", label: "Library", glyph: "L" },
  { id: "settings", label: "Settings", glyph: "⚙" },
  { id: "profile", label: "Profile", glyph: "P" },
];

type ItemProps = {
  readonly id: string;
  readonly label: string;
  readonly glyph: string;
  readonly active: boolean;
  readonly onSelect: (id: string) => void;
};

/** Memoized: only the item whose `active` flag changes should render when the route changes. */
const NavItem = memo(function NavItem({ id, label, glyph, active, onSelect }: ItemProps) {
  const ring = `ring:nav:${id}`;
  return (
    <Pressable
      ref={(handle) => registerFocusable(`nav:${id}`, handle)}
      nativeID={`nav:${id}`}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      tvFocusPresentation={{ presence: { nativeID: ring, opacity: { focused: 1, resting: 0 } } }}
      onPress={() => onSelect(id)}
      style={{ width: 160, height: 84, marginBottom: 20 }}
    >
      {({ focused }) => (
        <>
          <View
            style={{
              width: 160,
              height: 84,
              borderRadius: 16,
              overflow: "hidden",
              backgroundColor: active ? colors.accentFill : colors.panel,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text style={{ fontSize: 26, color: active ? colors.text : colors.muted }}>
              {glyph}
            </Text>
            <Text style={{ fontSize: 18, color: active ? colors.text : colors.muted }}>
              {label}
            </Text>
          </View>
          <View
            nativeID={ring}
            pointerEvents="none"
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              width: 160,
              height: 84,
              borderRadius: 16,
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

export const NavRail = memo(function NavRail({
  active,
  onSelect,
}: {
  readonly active: Route;
  readonly onSelect: (id: string) => void;
}) {
  return (
    <View
      nativeID="nav-rail"
      style={{
        width: size.railWidth,
        height: size.height,
        paddingLeft: 20,
        paddingTop: 230,
        backgroundColor: colors.rail,
      }}
    >
      {navItems.map((item) => (
        <NavItem
          key={item.id}
          id={item.id}
          label={item.label}
          glyph={item.glyph}
          active={item.id === active}
          onSelect={onSelect}
        />
      ))}
    </View>
  );
});
