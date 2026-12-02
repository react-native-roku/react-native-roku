import { useState } from "react";
import { Pressable, Text, View } from "react-native";

export default function Feed() {
  const [count, setCount] = useState(0);
  return (
    <View style={{ flex: 1, padding: 120 }}>
      <Text style={{ color: "#ffffff", fontSize: 56, marginBottom: 48 }}>Feed</Text>
      <Pressable
        nativeID="feed-counter"
        testID="feed-counter"
        hasTVPreferredFocus
        style={{ width: 480, height: 80, justifyContent: "center" }}
        onPress={() => setCount((value) => value + 1)}
      >
        <Text style={{ color: "#ffffff", fontSize: 36 }}>Pressed {count} times</Text>
      </Pressable>
    </View>
  );
}
