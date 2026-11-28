import { RokuHostError } from "../scene/sceneGraph.types";

function component(name: string, message: string) {
  const unavailable = (): never => {
    throw new RokuHostError("C03_COMPONENT", message);
  };
  unavailable.displayName = `RokuUnsupported${name}`;
  return unavailable;
}
// Interop libraries such as NativeWind register every core component when they
// load, so these names stay importable and fail only when rendered.
export const VirtualizedList = component(
  "VirtualizedList",
  "VirtualizedList is not supported on Roku yet. Use FlatList instead.",
);
export const Switch = component(
  "Switch",
  "Switch is not supported on Roku yet. Build the toggle from a Pressable.",
);
