import { useEffect, useState } from "react";
import { BackHandler, Pressable, Text, View } from "react-native";
import { colors, size } from "../src/theme";

export const earlyRowMs = 100;
export const intendedRowMs = 450;
export const synopsis = "Across the bay, the last ferry disappears into the evening mist.";
export const actionLabels = [
  { id: "shape:sign-out", text: "Sign out of this device", width: 154 },
  { id: "shape:device-profiles", text: "Profiles on this device", width: 151 },
];
export const subtitle = {
  id: "shape:subtitle",
  text: "Watch-only access · Your history, your list, your next episode.",
  width: 427,
};
export const wrappedCredits = {
  id: "shape:wrapped-credits",
  lead: "Guide:",
  plain: "The last ferry carries three passengers from North Pier",
  italic: "across the bay",
  tail: "after midnight.",
};
export const greeting = { id: "shape:colour-glyph", text: "Hello 👋 from the North Pier" };
export const trackedMeta = { id: "shape:tracked-meta", text: "2008 · 88 MIN", spacing: 4 };
export const wrapBoundary = {
  synopsis: { id: "shape:wrap-synopsis", text: "The last ferry from North Pier crosses the bay." },
  card: { id: "shape:wrap-card", text: "The final ferry leaves before dawn." },
};
export const scaledLabel = { id: "shape:scaled-label", text: "Library audio" };
export const scaledClip = { id: "shape:scaled-clip", width: 35.34, height: 18 };

const heading = { fontSize: 46, fontWeight: "700", color: colors.text } as const;
const copy = { fontSize: 15, fontWeight: "500", color: colors.text } as const;
const credits = { fontSize: 13, lineHeight: 18, color: colors.text };

function TightLabel({ id, text, width }: (typeof actionLabels)[number]) {
  return (
    <View style={{ width, alignItems: "flex-start", overflow: "hidden" }}>
      <Text nativeID={id} numberOfLines={1} style={{ ...copy, maxWidth: width }}>
        {text}
      </Text>
    </View>
  );
}

function ShapeDetail() {
  return (
    <View nativeID="shape:detail" style={{ gap: 26 }}>
      <Text style={heading}>Last Ferry</Text>
      <Text
        nativeID={trackedMeta.id}
        style={{ color: colors.accent, fontSize: 22, letterSpacing: trackedMeta.spacing }}
      >
        {trackedMeta.text}
      </Text>
      <Text
        nativeID="shape:synopsis"
        style={{
          width: 850,
          fontSize: 27,
          fontStyle: "italic",
          letterSpacing: 0.6,
          color: colors.text,
        }}
      >
        {synopsis}
      </Text>
      <Text
        nativeID="shape:synopsis-upright"
        style={{ width: 850, fontSize: 27, letterSpacing: 0.6, color: colors.muted }}
      >
        {synopsis}
      </Text>
      <View
        style={{ width: 480, height: 44, transform: [{ scale: 2 }], transformOrigin: "left top" }}
      >
        <Text nativeID="shape:director" numberOfLines={1} style={credits}>
          <Text style={{ fontWeight: "700" }}>Director </Text>
          Lina Reyes
        </Text>
        <Text nativeID="shape:starring" numberOfLines={1} style={credits}>
          <Text style={{ fontWeight: "700" }}>Starring </Text>
          Maya Chen, Omar Vale
        </Text>
      </View>
      <Pressable
        nativeID="shape:play"
        accessibilityRole="button"
        hasTVPreferredFocus
        style={({ focused }) => ({
          marginTop: 45,
          width: 180,
          padding: 16,
          backgroundColor: focused ? colors.accentFill : colors.panel,
        })}
      >
        <Text style={{ color: colors.text, fontSize: 26 }}>Play</Text>
      </Pressable>
      <Text nativeID={greeting.id} style={{ color: colors.accent, fontSize: 30, letterSpacing: 3 }}>
        {greeting.text}
      </Text>
      <View style={{ width: 310, transform: [{ scale: 2 }], transformOrigin: "left top" }}>
        <Text
          nativeID={wrappedCredits.id}
          style={{ fontSize: 18, lineHeight: 24, color: colors.text }}
        >
          <Text style={{ fontWeight: "700" }}>{wrappedCredits.lead}</Text> {wrappedCredits.plain}{" "}
          <Text style={{ fontStyle: "italic", color: colors.accent }}>{wrappedCredits.italic}</Text>{" "}
          {wrappedCredits.tail}
        </Text>
      </View>
      <View style={{ position: "absolute", left: 975.4, top: 105, gap: 35 }}>
        <Text
          nativeID={wrapBoundary.synopsis.id}
          numberOfLines={2}
          style={{ width: 312.5, height: 90, fontSize: 24, lineHeight: 32, color: colors.text }}
        >
          {wrapBoundary.synopsis.text}
        </Text>
        <View style={{ width: 224.5, padding: 10, backgroundColor: colors.panel }}>
          <Text
            nativeID={wrapBoundary.card.id}
            numberOfLines={2}
            style={{ fontSize: 22, lineHeight: 28, color: colors.text }}
          >
            {wrapBoundary.card.text}
          </Text>
        </View>
        <View style={{ width: 180, transform: [{ scale: 2 }], transformOrigin: "left top" }}>
          <Text
            nativeID={scaledLabel.id}
            numberOfLines={1}
            style={{ width: 180, height: 28, fontSize: 19, lineHeight: 28, color: colors.text }}
          >
            {scaledLabel.text}
          </Text>
          <Text
            nativeID={scaledClip.id}
            numberOfLines={1}
            style={{
              width: scaledClip.width,
              height: scaledClip.height,
              fontSize: 14,
              lineHeight: 18,
              color: colors.accent,
              overflow: "hidden",
            }}
          >
            Play
          </Text>
        </View>
      </View>
    </View>
  );
}

function RowCard({
  intended,
  onOpen,
}: {
  readonly intended: boolean;
  readonly onOpen: () => void;
}) {
  const id = intended ? "shape:intended" : "shape:early";
  return (
    <Pressable
      nativeID={id}
      accessibilityRole="button"
      hasTVPreferredFocus={intended}
      onPress={onOpen}
      onFocus={() => console.log(`RNR_TV_SHAPE_FOCUS ${id}`)}
      style={({ focused }) => ({
        width: 460,
        padding: 18,
        backgroundColor: focused ? colors.accentFill : colors.panel,
      })}
    >
      <Text style={{ fontSize: 26, color: colors.text }}>
        {intended ? "Continue Watching · Last Ferry" : "My List · Across the Bay"}
      </Text>
    </Pressable>
  );
}

export function RendererShapes({ onExit }: { readonly onExit: () => void }) {
  const [early, setEarly] = useState(false);
  const [intended, setIntended] = useState(false);
  const [detail, setDetail] = useState(false);
  useEffect(() => {
    const earlyTimer = setTimeout(() => {
      console.log("RNR_TV_SHAPE_WAVE early");
      setEarly(true);
    }, earlyRowMs);
    const intendedTimer = setTimeout(() => {
      console.log("RNR_TV_SHAPE_WAVE intended");
      setIntended(true);
    }, intendedRowMs);
    return () => {
      clearTimeout(earlyTimer);
      clearTimeout(intendedTimer);
    };
  }, []);
  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (detail) setDetail(false);
      else onExit();
      return true;
    });
    return () => subscription.remove();
  }, [detail, onExit]);
  const open = () => setDetail(true);
  return (
    <View
      style={{
        width: size.width,
        height: size.height,
        padding: 160,
        backgroundColor: colors.background,
      }}
    >
      {detail ? (
        <ShapeDetail />
      ) : (
        <View nativeID="shape:home" style={{ gap: 24 }}>
          <Text style={heading}>Home</Text>
          <TightLabel {...subtitle} />
          <View style={{ flexDirection: "row", gap: 24 }}>
            {actionLabels.map((label) => (
              <TightLabel key={label.id} {...label} />
            ))}
          </View>
          <View style={{ minHeight: 70 }}>
            {intended ? (
              <RowCard intended onOpen={open} />
            ) : (
              <Pressable nativeID="shape:loading" hasTVPreferredFocus>
                <Text style={copy}>Loading Continue Watching…</Text>
              </Pressable>
            )}
          </View>
          {early ? <RowCard intended={false} onOpen={open} /> : null}
        </View>
      )}
    </View>
  );
}
