# StatusBar

[Component reference](README.md) · [Source](../../src/react-native/statusBar.ts) · [Tests](../../src/react-native/systemModules.test.ts)

Draw the program banner in the screen. Shared code can still include a
status bar declaration. Only the title strip is visible on Roku.

```tsx
import { StatusBar, Text, View } from "react-native";

export default function ProgramBanner() {
  return (
    <View>
      <StatusBar hidden />
      <View style={{ backgroundColor: "#152239", padding: 20 }}>
        <Text style={{ color: "white" }}>Live · Evening news</Text>
      </View>
    </View>
  );
}
```

## Roku limits

The component returns `null`. `currentHeight` is undefined. Setters do
not change the screen. `pushStackEntry` and `replaceStackEntry` return
copies of props that callers can pass back. The platform warning is
`C32_PLATFORM_API`.

## Troubleshooting

If a header position becomes invalid, check arithmetic involving
`StatusBar.currentHeight`. Use a zero fallback for absent height and
apply intentional TV margins to a [View](View.md).
