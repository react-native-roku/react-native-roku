import { expect, it } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { rokuColor, StyleSheet } from "./styleSheet";

const warnings = developmentWarnings();

it("applies a nested screen style override without changing the registered styles", () => {
  const styles = StyleSheet.create({
    base: { backgroundColor: "#123", opacity: 1, padding: 8 },
    selected: { backgroundColor: "#1a2b3c80", opacity: 0.5 },
  });
  const original = { ...styles.base };
  const resolved = StyleSheet.flatten(
    StyleSheet.compose(styles.base, [false, null, [styles.selected, { padding: 16 }]]),
  );
  expect(resolved).toEqual({ backgroundColor: "#1a2b3c80", opacity: 0.5, padding: 16 });
  expect(styles.base).toEqual(original);
  expect(rokuColor(resolved?.backgroundColor)).toBe("0x1A2B3C80");
  expect(rokuColor(styles.base.backgroundColor)).toBe("0x112233FF");
});

it("keeps stock conversion when a custom style preprocessor is unavailable", () => {
  const convert = () => "red";
  StyleSheet.setStyleAttributePreprocessor("backgroundColor", convert);
  StyleSheet.setStyleAttributePreprocessor("backgroundColor", convert);
  expect(rokuColor("rgb(300, 16, 32)")).toBe("0xFF1020FF");
  expect(rokuColor("#5a3c")).toBe("0x55AA33CC");
  expect(rokuColor(0xca345678)).toBe("0xCA345678");
  expect(rokuColor({ nativeColor: "unavailable" })).toBe("0x00000000");
  expect(warnings.count("C05_STYLE")).toBe(1);
  expect(warnings.count("C05_COLOR")).toBe(1);
});
