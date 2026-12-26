import { useReducer, useRef, type ElementRef } from "react";
import { Modal, Pressable, Text, TextInput, View } from "react-native";
import { editProfile, initialProfile, profileNameOnSave } from "./profile";

const label = { color: "#ffffff", fontSize: 32 };
const button = ({ focused }: { focused: boolean }) => ({
  width: 480,
  padding: 20,
  marginVertical: 10,
  backgroundColor: focused ? "#006e60" : "#213344",
});

export default function Settings() {
  const input = useRef<ElementRef<typeof TextInput>>(null);
  const [profile, edit] = useReducer(editProfile, initialProfile);
  const { saved, draft } = profile;
  const saveLabel = "Save as " + profileNameOnSave(profile);
  const cancel = () => edit({ type: "cancel" });
  return (
    <View style={{ width: 1920, height: 1080, padding: 120, backgroundColor: "#0d1b27" }}>
      <Text style={{ ...label, fontSize: 58 }}>{"Watching as " + saved}</Text>
      <Pressable
        nativeID="edit-profile"
        accessibilityRole="button"
        accessibilityLabel="Edit profile"
        accessibilityValue={{ text: saved }}
        hasTVPreferredFocus={!draft}
        style={button}
        onPress={() => edit({ type: "open" })}
      >
        <Text style={label}>Edit profile</Text>
      </Pressable>
      <Modal visible={!!draft} onRequestClose={cancel}>
        <View style={{ width: 1920, height: 1080, padding: 120, backgroundColor: "#0d1b27" }}>
          <Text style={label}>Profile name</Text>
          <Pressable
            nativeID="edit-name"
            accessibilityRole="button"
            accessibilityLabel="Change profile name"
            accessibilityValue={{ text: draft?.submitted ?? saved }}
            hasTVPreferredFocus
            style={button}
            onPress={() => input.current?.focus()}
          >
            <TextInput
              ref={input}
              nativeID="profile-name"
              accessibilityLabel="Profile name"
              focusable={false}
              maxLength={24}
              placeholder={initialProfile.saved}
              value={draft?.text ?? ""}
              onChangeText={(text) => edit({ type: "change", text })}
              onSubmitEditing={({ nativeEvent: { text } }) => edit({ type: "submit", text })}
              onBlur={() => edit({ type: "blur" })}
              style={label}
            />
          </Pressable>
          <Pressable
            nativeID="save"
            accessibilityRole="button"
            accessibilityLabel={saveLabel}
            style={button}
            onPress={() => edit({ type: "save" })}
          >
            <Text style={label} numberOfLines={2}>
              {saveLabel}
            </Text>
          </Pressable>
          <Pressable nativeID="cancel" accessibilityRole="button" style={button} onPress={cancel}>
            <Text style={label}>Cancel</Text>
          </Pressable>
        </View>
      </Modal>
    </View>
  );
}
