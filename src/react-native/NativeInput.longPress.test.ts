import { expect, it } from "vitest";
import { NativeInput, type TVEvent } from "./NativeInput";

it("reports a held key's long press once, as react-native-tvos does on Android TV", () => {
  const input = new NativeInput();
  const events: string[] = [];
  const stop = input.subscribe((event: TVEvent) => {
    events.push(`${event.eventType}:${event.eventKeyAction}${event.repeat ? ":repeat" : ""}`);
  });
  try {
    for (const phase of ["down", "repeat", "repeat", "up"] as const)
      input.dispatch({ key: "select", phase });
    input.dispatch({ key: "playPause", phase: "down" });
    input.dispatch({ key: "playPause", phase: "up" });
    for (const phase of ["down", "repeat", "up", "down", "repeat"] as const)
      input.dispatch({ key: "right", phase });
    expect(events).toEqual([
      "select:0",
      "select:0:repeat",
      "longSelect:0",
      "select:0:repeat",
      "select:1",
      "playPause:0",
      "playPause:1",
      "right:0",
      "right:0:repeat",
      "longRight:0",
      "right:1",
      "right:0",
      "right:0:repeat",
      "longRight:0",
    ]);
  } finally {
    stop();
    input.dispose();
  }
});
