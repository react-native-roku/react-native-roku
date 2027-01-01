import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { button, label } from "../../../controls";

export default function Feed() {
  const [count, setCount] = useState(0);
  return (
    <View style={{ flex: 1, padding: 120 }}>
      <Text style={{ color: "#ffffff", fontSize: 56, marginBottom: 48 }}>Feed</Text>
      <Pressable
        nativeID="feed-counter"
        testID="feed-counter"
        accessibilityRole="button"
        hasTVPreferredFocus
        style={button}
        onPress={() => setCount((value) => value + 1)}
      >
        <Text style={label}>
          {count} {count === 1 ? "press" : "presses"}
        </Text>
      </Pressable>
    </View>
  );
}
