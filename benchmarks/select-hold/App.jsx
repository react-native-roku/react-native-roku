import React, { useEffect, useRef, useState } from "react";
import { Pressable, Text } from "react-native";

// Leave the render thread free to receive key-up while JS is occupied.
// The host regression deterministically delivers the timer before key-up.
export default function App() {
  const [result, setResult] = useState(0);
  const work = useRef();
  useEffect(() => () => clearTimeout(work.current), []);
  const id = result === "long" ? "context-menu" : "tap-" + result;
  return (
    <Pressable
      key={id}
      nativeID={id}
      hasTVPreferredFocus
      delayLongPress={500}
      onPressIn={() => {
        work.current = setTimeout(() => {
          const start = Date.now();
          while (Date.now() - start < 650) {
            // A deliberately busy JS turn in this qualification fixture.
          }
          console.log("SELECT_TEST_BUSY_MS=" + (Date.now() - start));
        }, 0);
      }}
      onPress={() => setResult((value) => (typeof value === "number" ? value + 1 : value))}
      onLongPress={() => setResult("long")}
    >
      <Text>{id}</Text>
    </Pressable>
  );
}
