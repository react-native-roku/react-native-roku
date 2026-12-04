import { useEffect, useState } from "react";
import { BackHandler, Image, Modal, Pressable, Text, View } from "react-native";
import { Row } from "./Row";
import {
  cast,
  loadDetails,
  loadRelated,
  loadSupporting,
  type CatalogRows,
  type Item,
} from "./data";
import { focusById, registerFocusable } from "./focusRegistry";
import { useLoaded } from "./useLoaded";
import { colors, size } from "./theme";

const buttonStyle = ({ focused }: { focused: boolean }) => ({
  width: 300,
  height: 72,
  marginRight: 24,
  borderRadius: 14,
  justifyContent: "center" as const,
  alignItems: "center" as const,
  backgroundColor: focused ? colors.accent : colors.panel,
});

type DetailProps = {
  readonly item: Item;
  readonly catalog?: CatalogRows;
  readonly onBack: () => void;
  readonly onOpenRelated: (item: Item, from: string) => void;
};

/**
 * The detail screen. Its data arrives in waves: the synopsis first, then the
 * cast, then a related row. The buttons are there from the first frame, so
 * focus is already on Play when the waves land.
 */
export function Detail({ item, catalog, onBack, onOpenRelated }: DetailProps) {
  const [showMore, setShowMore] = useState(false);
  const details = useLoaded(item.id, () => loadDetails(item), "details");
  const supporting = useLoaded(item.id, loadSupporting, "supporting");
  const related = useLoaded(item.id, () => loadRelated(item, catalog), "related");
  useEffect(() => {
    // A Modal handles its own Back; this one is for the screen.
    if (showMore) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      onBack();
      return true;
    });
    return () => subscription.remove();
  }, [onBack, showMore]);
  const dismiss = () => setShowMore(false);
  return (
    <View
      nativeID="detail"
      style={{ width: size.width, height: size.height, backgroundColor: colors.background }}
    >
      <Image
        source={item.backdrop}
        resizeMode="cover"
        style={{ position: "absolute", left: 0, top: 0, width: size.width, height: 460 }}
      />
      <View style={{ position: "absolute", left: 80, top: 70, width: 1100 }}>
        <Text
          nativeID="detail-title"
          numberOfLines={2}
          style={{ fontSize: 56, lineHeight: 64, fontWeight: "bold", color: colors.text }}
        >
          {item.title}
        </Text>
        <Text style={{ marginTop: 8, fontSize: 22, letterSpacing: 4, color: colors.accent }}>
          {item.subtitle.toUpperCase()}
        </Text>
        <Text
          nativeID="detail-synopsis"
          numberOfLines={3}
          style={{
            marginTop: 16,
            width: 900,
            height: 100,
            fontSize: 24,
            lineHeight: 32,
            color: colors.muted,
          }}
        >
          {details ? details.synopsis : "Loading…"}
        </Text>
        <View style={{ flexDirection: "row", marginTop: 24 }}>
          <Pressable
            ref={(handle) => registerFocusable("detail:play", handle)}
            nativeID="detail:play"
            hasTVPreferredFocus
            accessibilityRole="button"
            style={buttonStyle}
          >
            <Text style={{ fontSize: 28, color: colors.text }}>Play</Text>
          </Pressable>
          <Pressable
            ref={(handle) => registerFocusable("detail:more", handle)}
            nativeID="detail:more"
            accessibilityRole="button"
            onPress={() => setShowMore(true)}
            style={buttonStyle}
          >
            <Text style={{ fontSize: 28, color: colors.text }}>More info</Text>
          </Pressable>
        </View>
      </View>
      <View style={{ position: "absolute", left: 80, top: 520, width: 1760, height: 120 }}>
        {supporting ? (
          <View nativeID="detail-cast" style={{ flexDirection: "row" }}>
            {cast.map((person) => (
              <View
                key={person.name}
                style={{
                  width: 400,
                  height: 110,
                  marginRight: 20,
                  borderRadius: 20,
                  overflow: "hidden",
                  flexDirection: "row",
                  alignItems: "center",
                  backgroundColor: colors.card,
                }}
              >
                <View
                  style={{
                    width: 80,
                    height: 80,
                    marginLeft: 16,
                    borderRadius: 40,
                    overflow: "hidden",
                  }}
                >
                  <Image source={person.avatar} style={{ width: 80, height: 80 }} />
                </View>
                <View style={{ marginLeft: 16 }}>
                  <Text style={{ fontSize: 26, color: colors.text }}>{person.name}</Text>
                  <Text style={{ fontSize: 16, letterSpacing: 3, color: colors.muted }}>
                    {person.role}
                  </Text>
                </View>
              </View>
            ))}
          </View>
        ) : (
          <Text style={{ fontSize: 22, color: colors.muted }}>Loading cast{"…"}</Text>
        )}
      </View>
      <View
        style={{
          position: "absolute",
          left: 0,
          top: 660,
          width: size.width,
          height: size.rowHeight,
        }}
      >
        {related ? (
          <Row
            title="Related"
            prefix="rel"
            row={0}
            items={related}
            width={size.width}
            onOpen={onOpenRelated}
          />
        ) : null}
      </View>
      <Modal
        visible={showMore}
        transparent
        onRequestClose={dismiss}
        onDismiss={() => focusById("detail:more")}
      >
        <View
          nativeID="detail-modal"
          style={{
            width: 760,
            height: 360,
            marginTop: 300,
            marginLeft: 580,
            padding: 40,
            borderRadius: 24,
            backgroundColor: colors.panel,
          }}
        >
          <Text style={{ fontSize: 34, letterSpacing: 2, color: colors.text }}>
            {item.title.length > 40 ? `${item.title.slice(0, 37)}…` : item.title}
          </Text>
          <Text style={{ marginTop: 16, fontSize: 24, lineHeight: 32, color: colors.muted }}>
            Subtitles: English, {"日本語"}, {"한국어"}. Audio: 5.1 {"🔊"}
          </Text>
          <View style={{ flexDirection: "row", marginTop: 36 }}>
            <Pressable
              nativeID="modal:ok"
              hasTVPreferredFocus
              accessibilityRole="button"
              onPress={dismiss}
              style={buttonStyle}
            >
              <Text style={{ fontSize: 28, color: colors.text }}>OK</Text>
            </Pressable>
            <Pressable
              nativeID="modal:cancel"
              accessibilityRole="button"
              onPress={dismiss}
              style={buttonStyle}
            >
              <Text style={{ fontSize: 28, color: colors.text }}>Cancel</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}
