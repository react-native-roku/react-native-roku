import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { colors } from "../src/theme";

const steps = [
  { width: 360, lines: 0, child: false },
  { width: 462, lines: 0, child: false },
  { width: 462, lines: 1, child: false },
  { width: 462, lines: 1, child: true },
  { width: 462, lines: 1, child: true },
  { width: 462.125, lines: 1, child: true },
] as const;

const paragraph = "Read panel width.\nLimit to one line.\nAdd the blue child.";
const text = { color: colors.text, fontSize: 26 };

export default function RichLayout() {
  const [step, setStep] = useState(0);
  const [measurement, setMeasurement] = useState({ step: 0, width: 0, height: 0 });
  const { width, lines, child } = steps[step];
  return (
    <View style={{ padding: 80, gap: 30, alignItems: "flex-start" }}>
      <Text style={{ ...text, fontSize: 44 }}>Layout observers</Text>
      <Pressable
        nativeID="layout:next"
        hasTVPreferredFocus
        onPress={() => setStep((current) => Math.min(current + 1, steps.length - 1))}
        style={({ focused }) => ({
          padding: 16,
          backgroundColor: focused ? colors.accentFill : colors.panel,
        })}
      >
        <Text style={text}>Next layout</Text>
      </Pressable>
      <Text style={text}>
        Step {step + 1} · Observed {measurement.step + 1} · {measurement.width} ×{" "}
        {measurement.height}
      </Text>
      <View
        style={{ width, backgroundColor: colors.panel }}
        onLayout={(event) => {
          const { width, height } = (
            event as { nativeEvent: { layout: { width: number; height: number } } }
          ).nativeEvent.layout;
          setMeasurement({ step, width, height });
        }}
      >
        <View
          style={{ position: "absolute", width, height: 1 }}
          onLayout={() => {
            throw new Error("Fixture layout observer threw");
          }}
        />
        <View
          style={{ position: "absolute", width, height: 1 }}
          onLayout={() => Promise.reject(new Error("Fixture layout observer rejected"))}
        />
        <Text style={{ ...text, lineHeight: 36 }} numberOfLines={lines}>
          {paragraph}
        </Text>
        {child && <View style={{ height: 54, backgroundColor: colors.accentFill }} />}
      </View>
    </View>
  );
}
