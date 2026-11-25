import { useState } from "react";
import { Modal, Pressable, Text, TextInput, View } from "react-native";

export default function Settings() {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("Guest");
  return (
    <View style={{ width: 1920, height: 1080, padding: 60 }}>
      <Text nativeID="settings-title">Settings</Text>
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
