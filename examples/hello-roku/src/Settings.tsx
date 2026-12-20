import { useState } from "react";
import { Modal, Pressable, Text, TextInput, View } from "react-native";

const label = { color: "#ffffff", fontSize: 32 };
const button = ({ focused }: { focused: boolean }) => ({
  width: 480,
  padding: 20,
  marginVertical: 10,
  backgroundColor: focused ? "#006e60" : "#213344",
});

export default function Settings() {
  const [profile, save] = useState("Guest");
  const [draft, edit] = useState("");
  const [open, show] = useState(false);
  return (
    <View style={{ width: 1920, height: 1080, padding: 120, backgroundColor: "#0d1b27" }}>
      <Text style={{ ...label, fontSize: 58 }}>{"Watching as " + profile}</Text>
      <Pressable
        nativeID="edit-profile"
        accessibilityRole="button"
        hasTVPreferredFocus={!open}
        style={button}
        onPress={() => {
          edit(profile);
          show(true);
        }}
      >
        <Text style={label}>Edit profile</Text>
      </Pressable>
      <Modal visible={open} onRequestClose={() => show(false)}>
        <View style={{ width: 1920, height: 1080, padding: 120, backgroundColor: "#0d1b27" }}>
          <Text style={label}>Profile name</Text>
          <TextInput
            nativeID="profile-name"
            accessibilityLabel="Profile name"
            value={draft}
            onChangeText={edit}
            style={{ ...label, width: 640, height: 80, padding: 12, backgroundColor: "#213344" }}
          />
          <Pressable
            nativeID="save"
            accessibilityRole="button"
            hasTVPreferredFocus
            style={button}
            onPress={() => {
              save(draft.trim() || "Guest");
              show(false);
            }}
          >
            <Text style={label}>Save</Text>
          </Pressable>
          <Pressable
            nativeID="cancel"
            accessibilityRole="button"
            style={button}
            onPress={() => show(false)}
          >
            <Text style={label}>Cancel</Text>
          </Pressable>
        </View>
      </Modal>
    </View>
  );
}
