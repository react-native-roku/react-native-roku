import type {
  NativeKeyRoute,
  NativeRemoteEvent,
  NativeSelectTiming,
} from "../react-native/NativeInput";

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

/** Correlates a JS long-press timer with the physical Select that started it.
 * The router ignores a check that arrives after key-up or during a later tap. */
export class RouterSelectHold {
  private held?: { serial: number; report?: (ms: number) => void };

  constructor(private readonly check: (serial: number) => void) {}

  reset(): void {
    this.held = undefined;
  }

  confirmation(event: Readonly<Record<string, unknown>>): boolean {
    const serial = event.confirmedselect;
    if (typeof serial !== "number") return false;
    const held = this.held;
    if (held?.serial === serial && validDuration(event.heldms)) {
      const report = held.report;
      held.report = undefined;
      report?.(event.heldms);
    }
    return true;
  }

  timing(
    event: Readonly<Record<string, unknown>>,
    phase: NativeRemoteEvent["phase"],
  ): NativeSelectTiming | undefined {
    if (phase !== "repeat") this.reset();
    const serial = event.selectserial;
    if (!Number.isSafeInteger(serial) || typeof serial !== "number" || !validDuration(event.heldms))
      return;
    if (phase !== "down") return { elapsedMs: event.heldms };
    const held: NonNullable<RouterSelectHold["held"]> = { serial };
    this.held = held;
    return {
      elapsedMs: event.heldms,
      confirm: (report) => {
        if (this.held !== held) return;
        held.report = report;
        this.check(serial);
      },
    };
  }
}

function validDuration(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}
