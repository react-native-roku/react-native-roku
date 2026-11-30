import type { NativeKeyRoute } from "../react-native/NativeInput";

/** The key event the focus router (RNRFocusRouter) writes: what Roku sent and,
 * once the router has a table, what it did. */
export interface FocusRouterKeyEvent {
  readonly key: string;
  readonly press: boolean;
  readonly session?: string;
  readonly generation?: number;
  readonly moved?: boolean;
  readonly focus?: string;
  readonly from?: string;
  readonly sequence?: number;
  readonly forwarded?: number;
}

/** The route of a router key event, or undefined for a plain key. The event
 * comes from BrightScript, so every field is checked. */
export function routeOf(event: Readonly<Record<string, unknown>>): NativeKeyRoute | undefined {
  if (typeof event.generation !== "number") return undefined;
  const moved = event.moved === true;
  const focus =
    moved && typeof event.focus === "string" && typeof event.sequence === "number"
      ? {
          id: event.focus,
          sequence: event.sequence,
          ...(typeof event.from === "string" ? { from: event.from } : {}),
        }
      : undefined;
  return {
    ...(typeof event.session === "string" ? { session: event.session } : {}),
    generation: event.generation,
    ...(moved ? { moved } : {}),
    ...(focus ? { focus } : {}),
    ...(typeof event.forwarded === "number" ? { forwarded: event.forwarded } : {}),
  };
}
