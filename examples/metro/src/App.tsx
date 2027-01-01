import React, { useState, useEffect } from "react";
import { Text, View, TextInput } from "react-native";
import { StyleSheet, useColorScheme } from "react-native";
import { configureIntlTimeZone } from "react-native-roku/intl/en";

export function qualifyIntl() {
  configureIntlTimeZone("America/New_York");
  const currency = new Intl.NumberFormat("en", { style: "currency", currency: "USD" }).format(
    1234.5,
  );
  const numeric = new Intl.Collator("en", { numeric: true }).compare("item2", "item10");
  if (currency !== "$1,234.50" || numeric >= 0) throw Error("Metro lost required Intl data");
  return { currency, numeric };
}

const styles = StyleSheet.create({
  box: { width: 320, height: 120, padding: 8 },
  input: { width: 200, height: 30 },
  focused: { borderColor: "red" },
});
export let update: (value: string) => void;
export let effectSetups = 0;
export let effectCleanups = 0;
export let observedLayout: { width: number; height: number } | undefined;

export default function App() {
  const [value, setValue] = useState("Metro cold start");
  update = setValue;
  const [focused, setFocused] = useState(false);
  useColorScheme();
  useEffect(() => {
    effectSetups++;
    return () => {
      effectCleanups++;
    };
  }, []);
  return (
    <View
      nativeID="metro-box"
      style={styles.box}
      onLayout={(event) => {
        observedLayout = (event as { nativeEvent: { layout: { width: number; height: number } } })
          .nativeEvent.layout;
      }}
    >
      <Text>{value}</Text>
      <TextInput
        nativeID="metro-focus-input"
        style={[styles.input, focused && styles.focused]}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        defaultValue="Styled field"
      />
    </View>
  );
}
