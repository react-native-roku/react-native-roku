import { memo } from "react";
import { Image, Pressable, Text, View } from "react-native";
import { launchDialogRef } from "react-native-roku/app-registry";
import { avatars, profiles } from "./data";
import { registerFocusable } from "./focusRegistry";
import { colors, size } from "./theme";

const cardWidth = 300;
const cardHeight = 360;
const pickerStyle = {
  width: size.width,
  height: size.height,
  backgroundColor: colors.background,
  alignItems: "center",
  paddingTop: 220,
} as const;
const profileRowStyle = { flexDirection: "row", marginTop: 80 } as const;

const Profile = memo(function Profile({
  index,
  onPick,
}: {
  readonly index: number;
  readonly onPick: (index: number) => void;
}) {
  const ring = `ring:profile:${index}`;
  return (
    <Pressable
      ref={(handle) => registerFocusable(`profile:${index}`, handle)}
      nativeID={`profile:${index}`}
      hasTVPreferredFocus={index === 0}
      accessibilityRole="button"
      accessibilityLabel={profiles[index]}
      tvFocusPresentation={{ presence: { nativeID: ring, opacity: { focused: 1, resting: 0 } } }}
      onPress={() => onPick(index)}
      style={({ focused }) => ({
        width: cardWidth,
        height: cardHeight,
        marginHorizontal: 20,
        transform: [{ scale: focused ? 1.06 : 1 }],
      })}
    >
      {({ focused }) => (
        <>
          <View
            style={{
              width: cardWidth,
              height: cardHeight,
              borderRadius: 28,
              overflow: "hidden",
              backgroundColor: colors.card,
              alignItems: "center",
              paddingTop: 50,
            }}
          >
            {/* A circle cut from a square image: a rounded clip inside a rounded clip. */}
            <View style={{ width: 180, height: 180, borderRadius: 90, overflow: "hidden" }}>
              <Image source={avatars[index]} style={{ width: 180, height: 180 }} />
            </View>
            <Text style={{ marginTop: 30, fontSize: 36, color: colors.text }}>
              {profiles[index]}
            </Text>
          </View>
          <View
            nativeID={ring}
            pointerEvents="none"
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              width: cardWidth,
              height: cardHeight,
              borderRadius: 28,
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

export function ProfilePicker({ onPick }: { readonly onPick: (index: number) => void }) {
  return (
    <View ref={launchDialogRef()} nativeID="profile-picker" style={pickerStyle}>
      <Text style={{ fontSize: 40, letterSpacing: 8, color: colors.text }}>
        WHO{"’"}S WATCHING? {"👋"} {"誰が見ていますか"}
      </Text>
      <View style={profileRowStyle}>
        {profiles.map((_, index) => (
          <Profile key={index} index={index} onPick={onPick} />
        ))}
      </View>
    </View>
  );
}
