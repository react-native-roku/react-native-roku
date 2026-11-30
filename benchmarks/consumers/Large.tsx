import { useState } from "react";
import { Frame } from "./large/Frame";
import { screens } from "./large/screens";

// A large app: benchmarks/consumers/largeApp.mjs writes its 1,500 modules into
// src/large. The first screen shows "Large app ready"; Open moves on through
// the navigator's screens.
export default function Large() {
  const [index, setIndex] = useState(0);
  const Screen = screens[index]!;
  return (
    <Frame title={index === 0 ? "Large app ready" : `Screen ${index}`}>
      <Screen onOpen={setIndex} />
    </Frame>
  );
}
