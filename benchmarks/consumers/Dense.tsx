import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";

// A text-dense settings screen shaped like a real TV app's: a rail, four
// sections of rows, each with a title, a wrapped description and a segmented
// control with focus rings, gaps, percentage widths and flex: 1. About 300
// layout nodes. Choosing a segment changes the row's description and removes
// its last segment, a layout change in the middle of the screen.
const sections = ["Playback", "Subtitles", "Audio", "Display"];
const choices = ["Small", "Medium", "Large"];
const long =
  "A longer description of what this setting changes, which wraps onto a second line on a TV";

function Row({ section, row }: { section: number; row: number }) {
  const [chosen, setChosen] = useState<number | undefined>();
  const id = `dense-${section}-${row}`;
  const shown = chosen === undefined ? choices : choices.slice(0, 2);
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 24, paddingVertical: 10 }}>
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={{ fontSize: 22, color: "white" }}>{`Setting ${section + 1}.${row + 1}`}</Text>
        <Text nativeID={id + "-description"} style={{ fontSize: 16, color: "#aaaaaa" }}>
          {chosen === undefined ? long : `Chosen: ${choices[chosen]}`}
        </Text>
      </View>
      <View style={{ flexDirection: "row", width: "40%", justifyContent: "flex-end", gap: 8 }}>
        {shown.map((label, index) => (
          <Pressable
            key={label}
            nativeID={`${id}-${index}`}
            hasTVPreferredFocus={section === 0 && row === 0 && index === 0}
            onPress={() => setChosen(index)}
            style={({ focused }) => ({
              paddingHorizontal: 16,
              paddingVertical: 8,
              borderRadius: 8,
              alignItems: "center",
              backgroundColor: focused ? "#3456c0" : "#303040",
            })}
          >
            <View
              style={{
                position: "absolute",
                top: -3,
                left: -3,
                right: -3,
                bottom: -3,
                borderRadius: 10,
                borderWidth: 2,
                borderColor: "#ffffff22",
              }}
            />
            <Text style={{ fontSize: 18, color: "white" }}>{label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

export default function Dense() {
  return (
    <View style={{ width: 1920, height: 1080, flexDirection: "row", backgroundColor: "#101014" }}>
      <View style={{ width: 120, backgroundColor: "#18181c" }} />
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 48, gap: 32 }}>
        <Text nativeID="dense-title" style={{ fontSize: 40, color: "white", marginBottom: 8 }}>
          Dense settings
        </Text>
        {sections.map((name, section) => (
          <View
            key={name}
            style={{ gap: 8, padding: 16, borderRadius: 12, backgroundColor: "#1c1c22" }}
          >
            <Text style={{ fontSize: 26, color: "white", letterSpacing: 1 }}>{name}</Text>
            {[0, 1, 2, 3, 4].map((row) => (
              <Row key={row} section={section} row={row} />
            ))}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}
