# Platform

[Component reference](README.md) · [Source](../../src/react-native/environment.ts) · [Tests](../../src/react-native/platformFacts.test.ts)

Give viewers the right remote instructions on a help screen. Read the OS
version when the screen renders so the host has a chance to supply it.

```tsx
import { Platform, Text, View } from "react-native";

const hint = Platform.select({
  roku: "Press Back to return to the guide.",
  default: "Return to the guide to choose a program.",
});

export default function GuideHelp() {
  const version = Platform.constants.osVersion;
  return (
    <View style={{ backgroundColor: "#182235", padding: 40 }}>
      <Text style={{ color: "white", fontSize: 32 }}>{hint}</Text>
      <Text style={{ color: "#d3dfef", fontSize: 24 }}>
        {version ? "OS version " + version : "OS version unavailable"}
      </Text>
    </View>
  );
}
```

## Roku limits

- `OS` is `"roku"`, `isTV` is true and `isTVOS` is false. A fallback
  to an Android value or [platform file](../compatibility.md#how-roku-resolves-platform-code)
  leaves these facts unchanged.
- `Version` returns the host value as a number or string, or `0` without
  a supplied version. `constants.osVersion` is a string when present.
  The [SDK host](../../src/scene/createRokuHost.ts) passes `major.minor`.
  Record the full firmware build separately when reporting a TV issue.
  `constants.reactNativeVersion` describes the React Native API level.
  Use the installed package manifest for the renderer release.
- `select` checks own keys in this order — `roku`, `native`, `default`,
  `android`, `ios`. An explicit `roku: undefined` wins over a default.
  With no matching key the result is `undefined`.

## Troubleshooting

If you see `RNR_PLATFORM_SELECT_FALLBACK`, a development build selected a
mobile value. Supply a `roku` value or a portable `native` or `default`.
Keep platform-specific imports in separate files. Calling a function
inside the options object runs it before `select` chooses a branch.
Passing a function as a value returns that function for you to call.
