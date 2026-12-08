import { memo, useEffect, useRef, useState } from "react";
import {
  BackHandler,
  Pressable,
  ScrollView,
  Text,
  View,
  type ScrollViewHandle,
} from "react-native";

// Pinned row sizes from the anonymized single-Down host replay. The card
// content is owned fixture data. Home stays mounted while Detail covers it.
const rowSizes = [10, 9, 8, 17, 12, 7, 17];
const opener = "card-1-0";
const focusable = { width: 145, height: 112, marginRight: 12 };
const textColor = "#dde9ff";
const track = { color: textColor, fontSize: 15, letterSpacing: 0.7 };

const Home = memo(function Home({
  open,
  onOpen,
  openerRef,
}: {
  open: boolean;
  onOpen: () => void;
  openerRef: React.Ref<React.ElementRef<typeof Pressable>>;
}) {
  const page = useRef<ScrollViewHandle>(null);
  const [focused, setFocused] = useState("card-0-0");
  return (
    <View style={{ display: open ? "none" : "flex", width: 1920, height: 1080 }}>
      <Text style={{ color: textColor, fontSize: 32 }}>Tonight's catalog</Text>
      <ScrollView
        ref={page}
        nativeID="catalog-scroll"
        showsVerticalScrollIndicator={false}
        style={{ width: 1440, height: 300, flexGrow: 0 }}
        onFocus={(event) => {
          if (event.target.nativeID !== opener) return;
          // A focus callback owns this offset and vetoes native default reveal.
          // A whole-scene restoration here once delayed the following Select.
          page.current?.scrollTo({ y: 0, animated: false });
          event.preventDefault();
        }}
      >
        {rowSizes.map((length, row) => (
          <View key={row} style={{ width: 1440, height: 150 }}>
            <Text style={{ color: textColor, fontSize: 20 }}>
              {row === 0 ? "On Deck" : row === 1 ? "My List" : `Shelf ${row}`}
            </Text>
            <ScrollView horizontal nativeID={`shelf-${row}`} style={{ width: 1440, height: 120 }}>
              {Array.from({ length }, (_, column) => {
                const id = `card-${row}-${column}`;
                return (
                  <Pressable
                    key={id}
                    nativeID={id}
                    ref={id === opener ? openerRef : undefined}
                    hasTVPreferredFocus={id === "card-0-0" && focused === "card-0-0"}
                    onFocus={() => setFocused(id)}
                    onPress={id === opener ? onOpen : undefined}
                    style={{
                      ...focusable,
                      backgroundColor: focused === id ? "#345875" : "#203449",
                      borderRadius: 12,
                    }}
                  >
                    <View style={{ height: 62, backgroundColor: "#42627c" }} />
                    <Text numberOfLines={1} style={track}>
                      Feature {row}-{column}
                    </Text>
                    <Text style={{ color: textColor, fontSize: 12 }}>2026 · TV</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        ))}
      </ScrollView>
    </View>
  );
});

function Title() {
  return (
    <View style={{ width: 1920, padding: 70 }}>
      <Text style={{ ...track, fontSize: 58, letterSpacing: -0.8 }}>Night Train</Text>
      <Text style={{ ...track, fontSize: 23 }}>Stories along the northern route</Text>
      <Text numberOfLines={3} style={{ ...track, width: 900, lineHeight: 32, fontSize: 23 }}>
        A conductor follows a missing passenger into the mountains. The trail leads to an abandoned
        relay station and a recording that was never meant to reach the city.
      </Text>
      <Pressable hasTVPreferredFocus nativeID="title-play" style={{ width: 250, height: 72 }}>
        <Text style={{ color: textColor, fontSize: 25 }}>Play</Text>
      </Pressable>
    </View>
  );
}

export default function App() {
  const [open, setOpen] = useState(false);
  const openerRef = useRef<React.ElementRef<typeof Pressable>>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !open) openerRef.current?.requestTVFocus();
    wasOpen.current = open;
    if (open) {
      const back = BackHandler.addEventListener("hardwareBackPress", () => {
        setOpen(false);
        return true;
      });
      return () => back.remove();
    }
  }, [open]);
  return (
    <View style={{ width: 1920, height: 1080, backgroundColor: "#101a2b" }}>
      <Home open={open} onOpen={() => setOpen(true)} openerRef={openerRef} />
      {open && <Title />}
    </View>
  );
}
