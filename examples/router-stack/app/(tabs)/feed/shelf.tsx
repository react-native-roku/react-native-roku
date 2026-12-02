import { useRouter } from "expo-router";
import { Pressable, ScrollView, Text, View } from "react-native";

export default function Shelf() {
  const router = useRouter();
  return (
    <View style={{ flex: 1, padding: 32 }}>
      <Text style={{ color: "white", fontSize: 32 }}>Feed shelf</Text>
      <ScrollView
        horizontal
        nativeID="feed-shelf"
        testID="feed-shelf"
        style={{ width: 360, height: 100, flexGrow: 0 }}
      >
        {Array.from({ length: 6 }, (_, index) => (
          <Pressable
            key={index}
            nativeID={`shelf-card-${index}`}
            testID={`shelf-card-${index}`}
            onPress={() => router.push({ pathname: "/detail/[id]", params: { id: String(index) } })}
            style={({ focused }) => ({
              width: 120,
              height: 100,
              backgroundColor: focused ? "#3258ac" : "#303742",
            })}
          >
            <Text style={{ color: "white", fontSize: 26 }}>Item {index}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}
