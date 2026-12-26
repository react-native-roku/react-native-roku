# launchDialogRef

[Component reference](README.md) · [Source](../../src/application/AppRegistry.ts) · [Tests](../../src/application/launchComplete.test.ts)

Wrap an interactive startup step in a view with the host's dialog
ref. Select a profile, then return to the picker from Home. Only the
first visit should delay launch.

```tsx
import { useState } from "react";
import { Button, Text, View } from "react-native";
import { launchDialogRef } from "react-native-roku/app-registry";

export default function Profiles() {
  const [profile, setProfile] = useState<string | null>(null);
  if (profile === null) {
    return (
      <View key="picker" ref={launchDialogRef()}>
        <Text>Who is watching?</Text>
        <Button hasTVPreferredFocus title="Sam" onPress={() => setProfile("Sam")} />
        <Button title="Guest" onPress={() => setProfile("Guest")} />
      </View>
    );
  }
  return (
    <View key="home">
      <Text>Home for {profile}</Text>
      <Button hasTVPreferredFocus title="Switch profiles" onPress={() => setProfile(null)} />
    </View>
  );
}
```

## Roku limits

- The SDK host tracks one startup dialog at a time. A picker present
  at the first commit triggers `AppDialogInitiate`. Removing it triggers
  `AppDialogComplete` after the next native commit. With no other hold,
  `AppLaunchComplete` follows.
- After launch, `launchDialogRef()` returns `undefined`. The picker
  still works. In manual beacon mode the host supplies no dialog ref
  and your own host code is responsible for the signals.

## Troubleshooting

Unmount the picker when Home replaces it. Hiding a mounted view
leaves the ref attached. If the launch still appears stuck, check for
an outstanding [splash hold](../getting-started.md#launch-beacon).
The host tracks that independently. A 15-second warning about the
hold does not release it. Verify beacon order on the device.
