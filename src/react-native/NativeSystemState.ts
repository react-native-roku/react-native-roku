import { degraded, warnOnce } from "../host/degrade";
import { RokuHostError } from "../scene/sceneGraph.types";

export type AppStateStatus = "active" | "inactive" | "background";
export type ColorSchemeName = "light" | "dark" | null;
declare const __RNR_APPEARANCE_DEFAULT__: ColorSchemeName;

export type ColorSchemeOverride = ColorSchemeName | "auto" | "unspecified";
/** The device's network link as Roku reports it: no addresses or network names. */
export interface NetworkFacts {
  readonly connected: boolean;
  /** Roku's `GetConnectionType()`: `WiFiConnection`, `WiredConnection` or empty. */
  readonly connectionType?: string;
  /** Roku's last internet check, when the firmware reports one. */
  readonly internet?: boolean;
}
export interface SystemSnapshot {
  readonly appState: AppStateStatus | null;
  readonly appFocused?: boolean;
  readonly colorScheme: ColorSchemeName;
  readonly reduceMotion?: boolean;
  readonly screenReader?: boolean;
  readonly timeZone?: string;
  readonly network?: NetworkFacts;
  /** The URL that opened the channel, when the launcher supplied one. */
  readonly initialURL?: string;
  /** The last incoming URL, or null after the app clears it. */
  readonly linkingURL?: string | null;
}
export type SystemEvent = {
  readonly type:
    | "appState"
    | "appFocus"
    | "appearance"
    | "reduceMotion"
    | "screenReader"
    | "memoryWarning"
    | "timeZone"
    | "network"
    | "url";
  readonly value: unknown;
};

const warnSystemObserver = () =>
  warnOnce(
    "native-system-observer",
    "C01_SYSTEM_OBSERVER",
    "A native system observer failed. Other observers still receive updated device facts.",
  );

const warnAnnouncement = () =>
  warnOnce(
    "native-accessibility-speech",
    "C25_ANNOUNCE",
    "Roku could not submit an accessibility announcement. Other announcements can continue.",
  );

function snapshotUpdate(update: Partial<SystemSnapshot>): Partial<SystemSnapshot> {
  const copy = { ...update };
  if (Object.hasOwn(copy, "network") && copy.network) {
    const { connected, connectionType, internet } = copy.network;
    copy.network = Object.freeze({
      connected,
      ...(typeof connectionType === "string" ? { connectionType } : {}),
      ...(typeof internet === "boolean" ? { internet } : {}),
    });
  }
  return copy;
}

/** Facts are published by a lifecycle/accessibility adapter, never inferred from renderer identity. */
export class NativeSystemState {
  private snapshot: SystemSnapshot;
  private override: ColorSchemeName = null;
  private readonly listeners = new Set<(event: SystemEvent) => void>();
  private pendingEvents?: SystemEvent[];
  constructor(
    initial: Partial<SystemSnapshot> = {},
    private readonly announce?: (message: string, options?: { queue?: boolean }) => void,
  ) {
    this.snapshot = Object.freeze({
      appState: null,
      colorScheme: null,
      ...snapshotUpdate(initial),
    });
  }
  getSnapshot(): SystemSnapshot {
    return this.snapshot;
  }
  getColorScheme(): ColorSchemeName {
    return (
      this.override ??
      this.snapshot.colorScheme ??
      (typeof __RNR_APPEARANCE_DEFAULT__ === "undefined" ? null : __RNR_APPEARANCE_DEFAULT__)
    );
  }
  subscribe(listener: (event: SystemEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  get listenerCount(): number {
    return this.listeners.size;
  }
  publish(next: Partial<SystemSnapshot>): void {
    const previousColor = this.getColorScheme();
    const previous = this.snapshot;
    const current = (this.snapshot = Object.freeze({ ...previous, ...snapshotUpdate(next) }));
    const events: SystemEvent[] = [];
    // Two launches with the same URL are still two incoming events.
    if (next.linkingURL !== undefined) events.push({ type: "url", value: next.linkingURL });
    if (previous.appState !== current.appState)
      events.push({ type: "appState", value: current.appState });
    if (typeof current.appFocused === "boolean" && previous.appFocused !== current.appFocused)
      events.push({ type: "appFocus", value: current.appFocused });
    const color = this.getColorScheme();
    if (previousColor !== color) events.push({ type: "appearance", value: color });
    if (previous.reduceMotion !== current.reduceMotion)
      events.push({ type: "reduceMotion", value: current.reduceMotion });
    if (previous.screenReader !== current.screenReader)
      events.push({ type: "screenReader", value: current.screenReader });
    if (previous.timeZone !== current.timeZone)
      events.push({ type: "timeZone", value: current.timeZone });
    const network = current.network;
    if (
      previous.network?.connected !== network?.connected ||
      previous.network?.connectionType !== network?.connectionType ||
      previous.network?.internet !== network?.internet
    )
      events.push({ type: "network", value: network });
    this.emit(...events);
  }
  setColorScheme(scheme: ColorSchemeOverride): void {
    const before = this.getColorScheme();
    this.override = scheme === "light" || scheme === "dark" ? scheme : null;
    if (before !== this.getColorScheme())
      this.emit({ type: "appearance", value: this.getColorScheme() });
  }
  async isReduceMotionEnabled(): Promise<boolean> {
    return this.known(this.snapshot.reduceMotion, "reduced motion");
  }
  async isScreenReaderEnabled(): Promise<boolean> {
    return this.known(this.snapshot.screenReader, "screen reader");
  }
  announceForAccessibility(message: string, options?: { queue?: boolean }): void {
    // React Native speaks nothing when no screen reader is listening.
    if (!this.announce) {
      degraded(
        "C25_ANNOUNCE",
        "The host has no accessibility announcement capability; the announcement is not spoken.",
      );
      return;
    }
    try {
      const result: unknown = this.announce(message, options);
      if (result != null && (typeof result === "object" || typeof result === "function"))
        void Promise.resolve(result).catch(warnAnnouncement);
    } catch {
      warnAnnouncement();
    }
  }
  publishMemoryWarning(): void {
    this.emit({ type: "memoryWarning", value: undefined });
  }
  private known(value: boolean | undefined, name: string): boolean {
    if (value === undefined)
      throw new RokuHostError(
        "C25_PREFERENCE_PENDING",
        `The device ${name} preference has not been supplied`,
      );
    return value;
  }
  private emit(...events: SystemEvent[]): void {
    if (events.length === 0) return;
    if (this.pendingEvents) {
      this.pendingEvents.push(...events);
      return;
    }
    this.pendingEvents = events;
    try {
      // Reentrant updates append after the remaining events from this snapshot.
      for (const event of events) this.deliver(event);
    } finally {
      this.pendingEvents = undefined;
    }
  }
  private deliver(event: SystemEvent): void {
    for (const listener of [...this.listeners]) {
      try {
        const result: unknown = listener(event);
        if (result != null && (typeof result === "object" || typeof result === "function"))
          void Promise.resolve(result).catch(warnSystemObserver);
      } catch {
        warnSystemObserver();
      }
    }
  }
}
