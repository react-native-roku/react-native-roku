# useTVEventHandler

[Component reference](README.md) · [Source](../../src/react-native/environment.ts) · [Tests](../../src/react-native/NativeInput.longPress.test.ts)

Let Play/Pause toggle automatic advancement of a slide show. Keep the
on-screen button available for a viewer using Select. The parent
supplies the current slide and decides when to advance it.

```tsx
import { Button, Text, View, useTVEventHandler } from "react-native";

type Props = { title: string; paused: boolean; toggle: () => void };

export default function SlideControls({ title, paused, toggle }: Props) {
  useTVEventHandler((event) => {
    if (event.eventType === "playPause" && event.eventKeyAction === 0 && !event.repeat) {
      toggle();
    }
  });
  return (
    <View>
      <Text>{title}</Text>
      <Button title={paused ? "Resume slides" : "Pause slides"} onPress={toggle} />
    </View>
  );
}
```

## Roku limits

The [key session](../../src/services/RokuKeySession.ts) maps the device’s
`play` key to `playPause`. A press has `eventKeyAction` 0 and release
has 1. Repeats also have action 0. On the first repeat the
[input dispatcher](../../src/react-native/NativeInput.ts) sends an
additional long event such as `longPlayPause`. That extra event has
action 0 and `repeat: false`, just like a fresh press. Match the name
as well as the action and repeat flag.

For a focused card, use [Pressable](Pressable.md#distinguish-a-tap-from-a-hold)
to give Select a hold threshold. Changing `delayLongPress` on the card
doesn't change when this hook receives `longSelect`.

The hook subscribes while mounted. If a covered screen stays mounted,
guard its actions with screen visibility or unmount the controls.
A `cancel` event can accompany focus requests, loss of foreground
or text entry. Clear any held-key state then.

For a subscription outside a component, `TVEventHandler.addListener`
uses the latest mounted host binding at the time of the call. Keep
the returned subscription and call `remove()` when done. If you see
`C07_INPUT_HOST`, check that a root with an input port is mounted.
Register again once the port is available.

## Troubleshooting

If Select triggers an action twice, check for a global observer and
a focused [Pressable](Pressable.md) handling the same key. For Back
use [BackHandler](BackHandler.md). The [default preview](../../build/project.mjs)
maps Enter to Select and Escape to Back. It has no Play/Pause key.
Custom previews using [`bindPreviewRemote`](../../src/testing/PreviewControls.ts)
also map Space to Select and Backspace to Back. Check Play/Pause on a device. See
[the streaming example](../examples.md#play-a-local-clip) for an app
that keeps requested and reported state separate.
