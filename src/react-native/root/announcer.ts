import type { PlacementSource } from "../../direct/engine.types";
import { accessibilitySpeech } from "../accessibility";
import type { NativePlacement } from "../nativeHostContext";
import type { NativeRootOptions } from "../nativeRoot.types";
import type { SystemEvent } from "../NativeSystemState";

type Spoken = { handle: NativePlacement["handle"]; text: string };

/** Screen-reader speech for focus and live regions, each de-duplicated per
 * native view so a re-render does not repeat an unchanged announcement. */
export class Announcer {
  private lastFocus?: Spoken & { id: string };
  private readonly live = new Map<string, Spoken>();

  constructor(
    private readonly options: NativeRootOptions,
    private readonly committed: PlacementSource,
    /** The root is mounted and the app is in the foreground. */
    private readonly allowed: () => boolean,
  ) {}

  speak(id: string, queue = false): void {
    const placement = this.committed.placements.get(id);
    if (
      !this.allowed() ||
      !placement ||
      placement.accessibilityHidden ||
      this.options.system?.getSnapshot().screenReader !== true
    )
      return;
    const message = placement.accessibility
      ? accessibilitySpeech(placement.accessibility, placement.accessibilityLabel)
      : (placement.accessibilityLabel ?? "");
    if (!message) return;
    const previous = queue
      ? this.live.get(id)
      : this.lastFocus?.id === id
        ? this.lastFocus
        : undefined;
    if (previous?.handle === placement.handle && previous.text === message) return;
    this.options.system.announceForAccessibility(message, { queue });
    if (queue) this.live.set(id, { handle: placement.handle, text: message });
    else this.lastFocus = { id, handle: placement.handle, text: message };
  }

  blur(id: string): void {
    if (this.lastFocus?.id === id) this.lastFocus = undefined;
  }

  /**
   * Speak the already-focused view when the screen reader turns on or the app
   * becomes active again. Turning the screen reader off forgets the last
   * focus speech, so the next availability repeats it.
   */
  systemChanged(event: SystemEvent): void {
    if (event.type === "screenReader" && event.value !== true) this.lastFocus = undefined;
    if (
      (event.type === "screenReader" && event.value === true) ||
      (event.type === "appState" && event.value === "active")
    ) {
      const focused = this.options.input?.focusedID;
      if (focused) this.speak(focused);
    }
  }

  /** Speak the focused view again when its spoken text changed. */
  refreshFocus(focused: string | null | undefined): void {
    if (focused && this.lastFocus?.id === focused) this.speak(focused);
  }

  /** Announce changed live regions. Returns false when `current` turned false. */
  announceLiveRegions(
    focused: string | null | undefined,
    current: () => boolean,
    placements: Iterable<readonly [string, NativePlacement]> = this.committed.placements,
  ): boolean {
    const { options } = this;
    for (const [id, placement] of placements) {
      if (!current()) return false;
      const semantics = placement.accessibility;
      if (
        id === focused ||
        !semantics ||
        semantics.live === "none" ||
        semantics.state.busy ||
        placement.accessibilityHidden
      )
        continue;
      // Live de-duplication is independent of focus de-duplication, even
      // when an assertive update interrupts the speech queue.
      const message = accessibilitySpeech(semantics, placement.accessibilityLabel);
      const previous = this.live.get(id);
      if (
        !message ||
        (previous?.handle === placement.handle && previous.text === message) ||
        !systemAllowsInput(options) ||
        options.system?.getSnapshot().screenReader !== true
      )
        continue;
      options.system.announceForAccessibility(message, {
        queue: semantics.live === "polite",
      });
      // Native ports may synchronously retire or replace this committed
      // tree. Its remaining regions and de-duplication state then retire.
      if (!current()) return false;
      this.live.set(id, { handle: placement.handle, text: message });
    }
    return true;
  }

  /** Forget speech of views that were removed or replaced. */
  retainPlaced(retiredID?: string): void {
    RNR_DIRECT: if (retiredID !== undefined) {
      this.live.delete(retiredID);
      this.blur(retiredID);
      return;
    }
    const { placements } = this.committed;
    for (const [id, previous] of this.live)
      if (placements.get(id)?.handle !== previous.handle) this.live.delete(id);
    if (this.lastFocus && placements.get(this.lastFocus.id)?.handle !== this.lastFocus.handle)
      this.lastFocus = undefined;
  }

  clear(): void {
    this.live.clear();
    this.lastFocus = undefined;
  }
}

export function systemAllowsInput(options: NativeRootOptions): boolean {
  const state = options.system?.getSnapshot().appState;
  return state !== "background" && state !== "inactive";
}
