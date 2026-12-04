import { memo, useCallback, useEffect, useState } from "react";
import { BackHandler, Image, Pressable, ScrollView, Text, View } from "react-native";
import { ProfilePicker } from "../src/ProfilePicker";
import { avatars, type Item } from "../src/data";
import { colors, size } from "../src/theme";
import { detailWaves, homeRows, homeWaves, relatedRows } from "./catalog";

const width = 210;
const artHeight = 115;
const text = { color: colors.text, fontSize: 20 } as const;
const tracked = { color: colors.text, fontSize: 27, letterSpacing: 0.4 } as const;

function useWaves(name: "home" | "detail", delays: readonly number[]) {
  const [ready, setReady] = useState(0);
  useEffect(() => {
    const timers = delays.map((ms, index) =>
      setTimeout(() => {
        console.log(`RNR_TV_HEAVY_WAVE ${name} ${index + 1}`);
        setReady(index + 1);
      }, ms),
    );
    return () => timers.forEach((timer) => clearTimeout(timer));
  }, [name, delays]);
  return ready;
}

const HeavyCard = memo(function HeavyCard({
  id,
  item,
  column,
  title,
  accent,
  preferred,
  onOpen,
}: {
  readonly id: string;
  readonly item: Item;
  readonly column: number;
  readonly title: boolean;
  readonly accent: boolean;
  readonly preferred: boolean;
  readonly onOpen?: (item: Item) => void;
}) {
  return (
    <Pressable
      nativeID={id}
      accessibilityLabel={item.title}
      hasTVPreferredFocus={preferred}
      onPress={onOpen ? () => onOpen(item) : undefined}
      style={{ width, height: 162 }}
    >
      {({ focused }) => (
        <>
          <View
            style={{
              borderRadius: 12,
              overflow: "hidden",
              backgroundColor: colors.card,
              height: 162,
            }}
          >
            <View style={{ width, height: artHeight, backgroundColor: colors.panel }}>
              <View
                style={{
                  width,
                  height: artHeight,
                  ...(accent && { borderRadius: 8, overflow: "hidden" as const }),
                }}
              >
                <Image source={item.art} style={{ width, height: artHeight }} />
              </View>
              <View
                style={{
                  position: "absolute",
                  bottom: 0,
                  width,
                  height: 24,
                  backgroundColor: colors.scrim,
                }}
              />
              {accent ? (
                <Image
                  source={avatars[column % avatars.length]}
                  style={{ position: "absolute", left: 10, top: 8, width: 28, height: 28 }}
                />
              ) : null}
            </View>
            {title ? (
              <View style={{ padding: 7 }}>
                <Text numberOfLines={1} style={text}>
                  {item.title}
                </Text>
              </View>
            ) : null}
          </View>
          <View
            pointerEvents="none"
            style={{
              position: "absolute",
              width,
              height: 162,
              borderRadius: 12,
              borderWidth: 3,
              borderColor: colors.accent,
              opacity: focused ? 1 : 0,
            }}
          />
        </>
      )}
    </Pressable>
  );
});

function Shelf({
  row,
  items,
  detail = false,
  visible = true,
  onOpen,
}: {
  readonly row: number;
  readonly items: readonly Item[];
  readonly detail?: boolean;
  readonly visible?: boolean;
  readonly onOpen?: (item: Item) => void;
}) {
  const scope = detail ? "related" : "home";
  return (
    <View nativeID={`heavy:${scope}:row:${row}`} style={{ marginBottom: 16, gap: 6 }}>
      <Text style={tracked}>
        {detail ? "Related collection" : "Archive collection"} {row + 1}
      </Text>
      <ScrollView
        horizontal
        style={{ width: 1_540, height: 174 }}
        contentContainerStyle={{ gap: 12 }}
      >
        {items.map((item, column) => (
          <HeavyCard
            key={item.id}
            id={`heavy:${scope}:card:${row}:${column}`}
            item={item}
            column={column}
            title={detail || column < 4}
            accent={!detail && column < 3}
            preferred={!detail && visible && row === 0 && column === 0}
            onOpen={onOpen}
          />
        ))}
      </ScrollView>
    </View>
  );
}

function Home({
  visible,
  onOpen,
}: {
  readonly visible: boolean;
  readonly onOpen: (item: Item) => void;
}) {
  const ready = useWaves("home", homeWaves);
  const hero = homeRows[0][0];
  return (
    <View
      nativeID="heavy:home"
      style={{
        display: visible ? "flex" : "none",
        width: size.width,
        height: size.height,
        flexDirection: "row",
        padding: 44,
        gap: 22,
      }}
    >
      <View style={{ width: 190, gap: 14, padding: 14, backgroundColor: colors.rail }}>
        {[
          "Archive",
          "Continue",
          "Collections",
          "Expeditions",
          "Library",
          "Profiles",
          "Settings",
        ].map((name) => (
          <Text key={name} style={text}>
            {name}
          </Text>
        ))}
      </View>
      <ScrollView style={{ width: 1_566, height: 980 }}>
        <View
          style={{
            width: 1_540,
            height: 245,
            padding: 24,
            marginBottom: 22,
            backgroundColor: colors.panel,
            gap: 12,
          }}
        >
          {ready > 0 ? (
            <Image
              source={hero.backdrop}
              style={{ position: "absolute", right: 0, top: 0, width: 730, height: 245 }}
            />
          ) : null}
          <Text style={{ ...tracked, fontSize: 45 }}>{hero.title}</Text>
          <Text style={text}>{hero.subtitle}</Text>
          <Text numberOfLines={2} style={{ ...tracked, width: 730, fontSize: 22 }}>
            {hero.synopsis}
          </Text>
        </View>
        {homeRows.slice(0, ready).map((items, row) => (
          <Shelf key={row} row={row} items={items} visible={visible} onOpen={onOpen} />
        ))}
      </ScrollView>
    </View>
  );
}

function Detail({ item, onBack }: { readonly item: Item; readonly onBack: () => void }) {
  const ready = useWaves("detail", detailWaves);
  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      onBack();
      return true;
    });
    return () => subscription.remove();
  }, [onBack]);
  return (
    <ScrollView
      nativeID="heavy:detail"
      style={{ width: size.width, height: size.height }}
      contentContainerStyle={{ paddingHorizontal: 82 }}
    >
      <View style={{ width: 1_540, minHeight: 360, gap: 14, paddingVertical: 24 }}>
        {ready > 0 ? (
          <Image
            source={item.backdrop}
            style={{ position: "absolute", right: 0, top: 0, width: 720, height: 340 }}
          />
        ) : null}
        <Text style={{ ...tracked, fontSize: 50 }}>{item.title}</Text>
        <Text style={text}>{item.subtitle}</Text>
        <View style={{ flexDirection: "row", gap: 20 }}>
          {["Play", "More info", "Save"].map((label, index) => (
            <Pressable
              key={label}
              nativeID={index === 0 ? "heavy:play" : `heavy:action:${index}`}
              hasTVPreferredFocus={index === 0}
              style={({ focused }) => ({
                width: 190,
                padding: 14,
                backgroundColor: focused ? colors.accentFill : colors.panel,
              })}
            >
              <Text style={{ ...text, fontSize: 25 }}>{label}</Text>
            </Pressable>
          ))}
        </View>
        {ready > 1 ? (
          <Text style={{ ...tracked, width: 770, fontSize: 23 }}>{item.synopsis}</Text>
        ) : null}
        {ready > 2 ? (
          <Text style={{ ...tracked, width: 770, fontSize: 22 }}>
            From the Field Archive · {item.title}
          </Text>
        ) : null}
      </View>
      {ready > 3 ? (
        <View nativeID="heavy:detail:cast" style={{ marginBottom: 18, gap: 9 }}>
          <Text style={tracked}>Cast and crew</Text>
          <View style={{ flexDirection: "row", gap: 20 }}>
            {["Kira Wells", "Oren Dale", "Mara Chen", "Sam Vale"].map((name, index) => (
              <View key={name} style={{ width: 170, gap: 5 }}>
                <View style={{ width: 76, height: 76, borderRadius: 38, overflow: "hidden" }}>
                  <Image source={avatars[index]} style={{ width: 76, height: 76 }} />
                </View>
                <Text style={text}>
                  <Text style={{ fontWeight: "700" }}>{index === 0 ? "Director " : "Cast "}</Text>
                  {name}
                </Text>
                <Text style={{ ...text, color: colors.muted }}>Field crew {index + 1}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}
      {relatedRows.slice(0, Math.max(0, ready - 4)).map((items, row) => (
        <Shelf key={row} row={row} items={items} detail />
      ))}
    </ScrollView>
  );
}

export default function HeavyReference() {
  const [picked, setPicked] = useState(false);
  const [detail, setDetail] = useState<Item | null>(null);
  const onOpen = useCallback((item: Item) => setDetail(item), []);
  const onBack = useCallback(() => setDetail(null), []);
  return (
    <View style={{ width: size.width, height: size.height, backgroundColor: colors.background }}>
      {picked ? (
        <Home visible={!detail} onOpen={onOpen} />
      ) : (
        <ProfilePicker onPick={() => setPicked(true)} />
      )}
      {detail ? <Detail key={detail.id} item={detail} onBack={onBack} /> : null}
    </View>
  );
}
