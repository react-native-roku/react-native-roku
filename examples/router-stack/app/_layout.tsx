import { Stack } from "expo-router";

// A stack of screens, as on a phone: pushing keeps the screen below mounted, and Back
// on the remote pops. `(tabs)` is a group with its own navigator; `detail/[id]` takes a
// parameter.
export default function RootLayout() {
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: "#101014" } }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="detail/[id]" options={{ title: "Detail" }} />
    </Stack>
  );
}
