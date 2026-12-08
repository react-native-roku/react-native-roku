import { expect, it } from "vitest";
import * as ReactNative from "./index";

// No core component is a placeholder any more. NativeWind-style interop
// libraries register every core component when they load, so each name must
// stay importable and be a real implementation.
it("exports real implementations, not placeholders, for implemented core components", () => {
  for (const name of [
    "Image",
    "ImageBackground",
    "ScrollView",
    "FlatList",
    "VirtualizedList",
    "SectionList",
    "TextInput",
    "ActivityIndicator",
    "Modal",
    "TouchableOpacity",
    "TouchableHighlight",
    "TouchableWithoutFeedback",
    "StatusBar",
    "Switch",
    "KeyboardAvoidingView",
  ] as const) {
    const component = ReactNative[name] as { displayName?: string };
    expect(component, name).toBeTruthy();
    expect(component.displayName ?? "", name).not.toMatch(/^RokuUnsupported/);
  }
});
