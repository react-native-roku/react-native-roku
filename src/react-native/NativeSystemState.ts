import { degraded, warnOnce } from "../host/degrade";
import { RokuHostError } from "../scene/sceneGraph.types";

export type AppStateStatus = "active" | "inactive" | "background";
export type ColorSchemeName = "light" | "dark" | null;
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
    | "network";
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
    return this.override ?? this.snapshot.colorScheme;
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
    this.snapshot = Object.freeze({ ...previous, ...snapshotUpdate(next) });
    if (previous.appState !== this.snapshot.appState)
      this.emit({ type: "appState", value: this.snapshot.appState });
    if (
      typeof this.snapshot.appFocused === "boolean" &&
      previous.appFocused !== this.snapshot.appFocused
    )
      this.emit({ type: "appFocus", value: this.snapshot.appFocused });
    if (previousColor !== this.getColorScheme())
      this.emit({ type: "appearance", value: this.getColorScheme() });
    if (previous.reduceMotion !== this.snapshot.reduceMotion)
      this.emit({ type: "reduceMotion", value: this.snapshot.reduceMotion });
    if (previous.screenReader !== this.snapshot.screenReader)
      this.emit({ type: "screenReader", value: this.snapshot.screenReader });
    if (previous.timeZone !== this.snapshot.timeZone)
      this.emit({ type: "timeZone", value: this.snapshot.timeZone });
    const network = this.snapshot.network;
    if (
      previous.network?.connected !== network?.connected ||
      previous.network?.connectionType !== network?.connectionType ||
      previous.network?.internet !== network?.internet
    )
      this.emit({ type: "network", value: network });
  }
  setColorScheme(scheme: ColorSchemeName | "unspecified"): void {
    const before = this.getColorScheme();
    this.override = scheme === "unspecified" ? null : scheme;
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
  private emit(event: SystemEvent) {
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
