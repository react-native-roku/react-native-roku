import { useRouter } from "expo-router";
import { Pressable, Text, View } from "react-native";
import { button, label } from "../controls";

export default function Home() {
  const router = useRouter();
  return (
    <View style={{ flex: 1, padding: 120 }}>
      <Text style={{ color: "#ffffff", fontSize: 56, marginBottom: 48 }}>Router Stack</Text>
      {[1, 2, 3].map((id) => (
        <Pressable
          key={id}
          nativeID={`home-${id}`}
          testID={`home-${id}`}
          accessibilityRole="button"
          hasTVPreferredFocus={id === 1}
          style={button}
          onPress={() => router.push({ pathname: "/detail/[id]", params: { id } })}
        >
          <Text style={label}>Open item {id}</Text>
        </Pressable>
      ))}
      <Pressable
        nativeID="open-tabs"
        testID="open-tabs"
        accessibilityRole="button"
        style={button}
        onPress={() => router.push("/feed")}
      >
        <Text style={label}>Open the tabs</Text>
      </Pressable>
    </View>
  );
}
