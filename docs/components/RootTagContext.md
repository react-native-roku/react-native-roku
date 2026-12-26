# RootTagContext

[Component reference](README.md) · [Source](../../src/react-native/utilities.ts) · [Tests](../../src/react-native/utilities.test.ts)

For a diagnostics panel, distinguish the default context from a value
supplied by a parent. This read does not move focus.

```tsx
import { useContext } from "react";
import { RootTagContext, Text } from "react-native";

export default function RootInfo() {
  const tag = useContext(RootTagContext);
  return <Text>{tag === 0 ? "Default root context" : "Root context " + tag}</Text>;
}
```

## Roku limits

This export is a React context. Its default value is 0 because the Roku
host does not assign React Native root tags. The compatibility
[app container](../../src/react-native/privateImports/AppContainer.ts)
uses a supplied `rootTag` or inherits its parent’s value. No view is
drawn by the provider itself.

## Troubleshooting

Seeing zero is normal. To direct focus to a control, use a mounted
view ref or [focus guide](TVFocusGuideView.md). Supplying a number to
a context provider does not create a native node or a focus target.
