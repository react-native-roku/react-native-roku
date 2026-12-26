# Linking

[Component reference](README.md) · [Source](../../src/react-native/linking.ts) · [Tests](../../src/react-native/linking.test.ts)

A link can open the app before a screen has mounted. Subscribe once near
the root, then read the initial URL. If a newer link arrives first, keep
it. This example recognizes `shelf://item/4` and `/item/4` and leaves other
paths at the shelf. The screen shows only the item number.

For a component entry, set `"inputLaunch": true` in `roku.config.json` and
rebuild to receive links while the channel runs.

```tsx
import { useEffect, useState } from "react";
import { Button, Linking, Text, View } from "react-native";

function itemFrom(url: string) {
  return /^(?:shelf:\/\/|\/)item\/(\d+)$/.exec(url)?.[1];
}

export default function Shelf() {
  const [item, setItem] = useState<string>();
  useEffect(() => {
    let acceptInitial = true;
    const subscription = Linking.addEventListener("url", ({ url }) => {
      acceptInitial = false;
      setItem(itemFrom(url));
    });
    void Linking.getInitialURL().then((url) => {
      if (acceptInitial && url) setItem(itemFrom(url));
    });
    return () => {
      acceptInitial = false;
      subscription.remove();
    };
  }, []);
  return (
    <View style={{ padding: 60, backgroundColor: "#182337" }}>
      <Text style={{ color: "white", fontSize: 32 }}>{item ? "Item " + item : "Shelf"}</Text>
      {item ? <Button title="Show shelf" onPress={() => setItem(undefined)} /> : null}
    </View>
  );
}
```

## Roku limits

- The [launch parser](../../src/scene/launchURL.ts) checks `url`,
  `contentId`, `contentID` and `contentid` in that order. The first string
  starting with a scheme and `://` or a single `/` wins. It passes the
  string through. It does not resolve an opaque media ID or validate
  the destination against the app's routes.
- `getInitialURL()` resolves to `null` without a launch URL. An input
  received [during startup](../../src/scene/SdkHost.test.ts) can become
  the initial URL. Once mounted, the [host](../../src/scene/createRokuHost.ts)
  publishes later inputs as `url` events. Sending the same URL twice
  can produce two events.
- `canOpenURL` resolves to `false` even for a link the channel can receive.
  `openURL` and `sendIntent` reject with `C09_EXTERNAL_URL`.
  `openSettings` opens no screen.

## Troubleshooting

Try `contentId=shelf://item/4` at startup. Select **Show shelf**, then
send `url=shelf://item/7` to the running channel. If only the first
works, check for `supports_input_launch=1` in the built manifest and
verify the listener is still mounted. Calling `getInitialURL` again
does not fetch later events.

Use [BackHandler](BackHandler.md) if remote Back should close a panel.
The **Show shelf** button here handles Select. When using a navigator,
let it own link handling and check its [path configuration](../../examples/native-stack).
