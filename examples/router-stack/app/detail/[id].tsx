import { useLocalSearchParams, useRouter } from "expo-router";
import { Pressable, Text, View } from "react-native";
import { button, label, nextItemId } from "../../controls";

export default function Detail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const next = nextItemId(id);
  return (
    <View style={{ flex: 1, padding: 120 }}>
      <Text style={{ color: "#ffffff", fontSize: 56, marginBottom: 48 }}>Item {id}</Text>
      {next !== undefined ? (
        <Pressable
          nativeID={`next-${id}`}
          testID={`next-${id}`}
          accessibilityRole="button"
          hasTVPreferredFocus
          style={button}
          onPress={() => router.push({ pathname: "/detail/[id]", params: { id: next } })}
        >
          <Text style={label}>Open item {next}</Text>
        </Pressable>
      ) : null}
      <Pressable
        nativeID={`back-${id}`}
        testID={`back-${id}`}
        accessibilityRole="button"
        hasTVPreferredFocus={next === undefined}
        style={button}
        onPress={() => router.back()}
      >
        <Text style={label}>Back</Text>
      </Pressable>
    </View>
  );
}
