import { useEffect, useState } from "react";
import { BackHandler, Pressable, Text, View } from "react-native";

// A stack of screens, each a 4 × 3 grid of cards. Opening a card pushes the
// next screen; the screens below stay mounted but hidden, as a native stack
// keeps them, and Back pops through BackHandler. Nothing asks for focus: the
// host focuses a new screen's first card, and after Back the card that opened
// the screen, however many cards the viewer browsed above it.
const columns = 4,
  rows = 3;

function Screen(props: { level: number; top: boolean; onOpen: () => void }) {
  return (
    <View
      style={{
        display: props.top ? "flex" : "none",
        position: "absolute",
        top: 0,
        left: 0,
        width: 1920,
        height: 1080,
        padding: 60,
        gap: 24,
        backgroundColor: "#101014",
      }}
    >
      <Text style={{ fontSize: 32, color: "white" }}>{`Level ${props.level}`}</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 24, width: columns * 324 }}>
        {Array.from({ length: columns * rows }, (_, index) => (
          <Pressable
            key={index}
            nativeID={`s${props.level}-c${index}`}
            onPress={props.onOpen}
            style={({ focused }) => ({
              width: 300,
              height: 160,
              borderRadius: 12,
              backgroundColor: focused ? "#3456c0" : "#303040",
            })}
          >
            <Text style={{ color: "white", fontSize: 24, margin: 16 }}>
              {`Card ${props.level}.${index}`}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

export default function Stack() {
  const [depth, setDepth] = useState(1);
  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (depth === 1) return false;
      setDepth(depth - 1);
      return true;
    });
    return () => subscription.remove();
  }, [depth]);
  return (
    <View style={{ width: 1920, height: 1080, backgroundColor: "#101014" }}>
      {Array.from({ length: depth }, (_, index) => (
        <Screen
          key={index}
          level={index + 1}
          top={index === depth - 1}
          onOpen={() => setDepth(depth + 1)}
        />
      ))}
    </View>
  );
}
