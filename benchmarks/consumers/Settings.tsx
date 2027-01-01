import { useEffect, useRef, useState } from "react";
import { Modal, Pressable, Text, TextInput, View } from "react-native";

import { runNativeSetup, type RokuStorageSection } from "react-native-roku/native";

let storage: RokuStorageSection;
runNativeSetup("settings", () => (platform) => {
  storage = platform.storage("preferences");
});

const layoutKey = "compact-layout";

export default function Settings() {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("Guest");
  const [layout, setLayout] = useState<"Comfortable" | "Compact" | "Loading" | "Error">("Loading");
  const saving = useRef(false);
  useEffect(() => {
    let mounted = true;
    storage.read(layoutKey).then(
      (value) => {
        if (mounted)
          setLayout(value === "1" ? "Compact" : value === null ? "Comfortable" : "Error");
      },
      () => {
        if (mounted) setLayout("Error");
      },
    );
    return () => {
      mounted = false;
    };
  }, []);
  async function toggleLayout() {
    if (saving.current || (layout !== "Comfortable" && layout !== "Compact")) return;
    saving.current = true;
    try {
      if (layout === "Compact") {
        await storage.write(layoutKey, null);
        setLayout("Comfortable");
      } else {
        await storage.write(layoutKey, "1");
        setLayout("Compact");
      }
    } catch {
      setLayout("Error");
    } finally {
      saving.current = false;
    }
  }
  return (
    <View style={{ width: 1920, height: 1080, padding: 60 }}>
      <Text nativeID="settings-title">Settings</Text>
      {/* Letter spacing draws through the device text raster; a slow raster
          leaves the first screen blank, so the journeys wait for this line. */}
      <Text nativeID="settings-tracked" style={{ fontSize: 24, letterSpacing: 2 }}>
        Profile and layout settings are saved on this device for the next launch
      </Text>
      <Text
        nativeID="settings-shadowed"
        style={{
          fontSize: 32,
          textShadowColor: "rgba(0,0,0,0.72)",
          textShadowOffset: { width: 0, height: 2 },
          textShadowRadius: 8,
        }}
      >
        Shadowed text is drawn and blurred on the device
      </Text>
      <Pressable
        nativeID="settings-edit"
        accessibilityRole="button"
        accessibilityLabel="Edit profile"
        hasTVPreferredFocus={!open}
        onPress={() => setOpen(true)}
      >
        <Text>Edit profile</Text>
      </Pressable>
      <Text nativeID="settings-value">{name}</Text>
      <Pressable nativeID="settings-layout" accessibilityRole="button" onPress={toggleLayout}>
        <Text>Change layout</Text>
      </Pressable>
      <Text nativeID="settings-layout-value">{layout}</Text>
      <Modal visible={open} onRequestClose={() => setOpen(false)}>
        <View style={{ width: 640, height: 400, backgroundColor: "black", padding: 24 }}>
          <Text>Profile name</Text>
          <TextInput
            nativeID="settings-name"
            accessibilityLabel="Profile name"
            value={name}
            onChangeText={setName}
          />
          <Pressable
            nativeID="settings-done"
            accessibilityRole="button"
            hasTVPreferredFocus
            onPress={() => setOpen(false)}
          >
            <Text>Done</Text>
          </Pressable>
        </View>
      </Modal>
    </View>
  );
}
