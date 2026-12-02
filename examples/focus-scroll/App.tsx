import { useState } from "react";
import { FlatList, Pressable, ScrollView, Text, View } from "react-native";

const items = Array.from({ length: 80 }, (_, index) => index);
const heightOf = (index: number) => (index % 2 ? 70 : 50);
const offsetOf = (index: number) => Math.floor(index / 2) * 120 + (index % 2 ? 50 : 0);

export default function App() {
  const [mode, setMode] = useState<"shelf" | "grid" | "list">("shelf");
  const button = (item: number, width: number, height: number) => (
    <Pressable
      key={item}
      nativeID={`${mode}-${item}`}
      testID={`${mode}-${item}`}
      hasTVPreferredFocus={item === 0}
      onPress={() => setMode(mode === "shelf" ? "grid" : mode === "grid" ? "list" : "shelf")}
      style={({ focused }) => ({
        width,
        height,
        justifyContent: "center",
        alignItems: "center",
        borderWidth: 2,
        borderColor: "#ffffff",
        backgroundColor: focused ? "#10736a" : "#1d3143",
      })}
    >
      <Text style={{ color: "white", fontSize: 24 }}>
        {mode} {item}
      </Text>
    </Pressable>
  );
  return (
    <View style={{ flex: 1, backgroundColor: "#101821", padding: 48 }}>
      <Text style={{ fontSize: 32, color: "white" }}>{mode}</Text>
      {mode === "shelf" ? (
        <ScrollView
          horizontal
          nativeID="viewport"
          style={{ width: 300, height: 90, flexGrow: 0 }}
          snapToInterval={100}
          snapToAlignment="center"
        >
          {items.slice(0, 8).map((item) => button(item, 100, 90))}
        </ScrollView>
      ) : mode === "grid" ? (
        <FlatList
          key="grid"
          nativeID="viewport"
          style={{ width: 300, height: 160, flexGrow: 0 }}
          numColumns={3}
          data={items.slice(0, 30)}
          keyExtractor={String}
          getItemLayout={(_, row) => ({ index: row, length: 80, offset: row * 80 })}
          renderItem={({ item }) => button(item, 100, 80)}
        />
      ) : (
        <FlatList
          key="list"
          nativeID="viewport"
          style={{ width: 300, height: 140, flexGrow: 0 }}
          data={items}
          keyExtractor={String}
          initialNumToRender={5}
          windowSize={3}
          contentInset={{ top: 8, bottom: 8 }}
          getItemLayout={(_, index) => ({
            index,
            length: heightOf(index),
            offset: offsetOf(index),
          })}
          renderItem={({ item }) => button(item, 300, heightOf(item))}
        />
      )}
    </View>
  );
}
