import { useLocalSearchParams, useRouter } from "expo-router";
import { Pressable, Text, View } from "react-native";

const button = { width: 480, height: 80, marginBottom: 24, justifyContent: "center" } as const;
const label = { color: "#ffffff", fontSize: 36 } as const;

export default function Detail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const next = String(Number(id) + 1);
  return (
    <View style={{ flex: 1, padding: 120 }}>
      <Text style={{ color: "#ffffff", fontSize: 56, marginBottom: 48 }}>Item {id}</Text>
      <Pressable
        nativeID={`next-${id}`}
        testID={`next-${id}`}
        hasTVPreferredFocus
        style={button}
        onPress={() => router.push({ pathname: "/detail/[id]", params: { id: next } })}
      >
        <Text style={label}>Open item {next}</Text>
      </Pressable>
      <Pressable style={button} onPress={() => router.back()}>
        <Text style={label}>Back</Text>
      </Pressable>
    </View>
  );
}
