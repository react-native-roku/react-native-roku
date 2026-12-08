import { Tabs } from "expo-router";

// Each tab stays mounted once it has been shown, with its state. The tab bar is a row
// of focusable views: move down from a screen to reach it.
export default function TabsLayout() {
  return (
    <Tabs screenOptions={{ headerShown: false, tabBarActiveTintColor: "#ffffff" }}>
      <Tabs.Screen name="feed" options={{ title: "Feed", tabBarButtonTestID: "tab-feed" }} />
      <Tabs.Screen
        name="settings"
        options={{ title: "Settings", tabBarButtonTestID: "tab-settings" }}
      />
    </Tabs>
  );
}
