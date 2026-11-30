import { Suspense, useState } from "react";
import { Text } from "react-native";
import { Frame } from "./large/Frame";
import { screens } from "./large/screens";

// A large app: benchmarks/consumers/largeApp.mjs writes its 1,500 modules into
// src/large. The first screen shows "Large app ready"; Open moves on through
// the navigator's screens. In the large-lazy fixture a screen shows "Loading"
// while React.lazy loads it.
export default function Large() {
  const [index, setIndex] = useState(0);
  const Screen = screens[index]!;
  return (
    <Frame>
      <Suspense fallback={<Text style={{ fontSize: 32, color: "#ffffff" }}>Loading</Text>}>
        <Screen onOpen={setIndex} />
      </Suspense>
    </Frame>
  );
}
