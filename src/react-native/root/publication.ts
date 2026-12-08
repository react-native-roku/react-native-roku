import { warnOnce } from "../../host/degrade";
import type { SceneRoot } from "../../renderer/SceneRoot";
import type { NativeRootOptions } from "../nativeRoot.types";
import type { Announcer } from "./announcer";
import { sameRect, type CommittedPlacements, type LayoutDelivery } from "./placementWalk";

export { Announcer, systemAllowsInput } from "./announcer";

/**
 * Work that follows each applied native commit, in order: input target
 * reconciliation, focus and live-region speech, waiting focus requests, then
 * the publication's changed onLayout callbacks in one React batch. A newer
 * publication or retirement stops the remaining work.
 */
export class PublicationQueue {
  private delivery: Promise<void> = Promise.resolve();

  constructor(
    private readonly options: NativeRootOptions,
    private readonly committed: CommittedPlacements,
    private readonly announcer: Announcer,
  ) {}

  /** Resolves once native commits and every queued publication have settled. */
  async whenCommitted(root: SceneRoot): Promise<void> {
    let delivery: Promise<void>;
    do {
      await root.whenCommitted();
      delivery = this.delivery;
      await delivery;
      await root.whenCommitted();
    } while (delivery !== this.delivery);
  }

  publish(
    root: SceneRoot,
    current: () => boolean,
    callbacks: readonly LayoutDelivery[],
    retryFocus?: () => void,
  ): void {
    const { options, committed, announcer } = this;
    this.delivery = Promise.resolve()
      .then(() => {
        if (!current()) return;
        options.input?.reconcileTargets();
        if (!current()) return;
        const focused = options.input?.focusedID;
        announcer.refreshFocus(focused);
        if (!announcer.announceLiveRegions(focused, current)) return;
        retryFocus?.();
        if (!current()) return;
        deliverLayouts(root, committed, callbacks, current);
      })
      .catch((error) => {
        options.onError?.(error instanceof Error ? error : new Error(String(error)), "uncaught");
        throw error;
      });
    void this.delivery.catch(() => undefined);
  }
}

const warnLayoutCallback = () =>
  warnOnce(
    "layout-callback",
    "C03_LAYOUT_CALLBACK",
    "A layout callback failed. Other layout observers still receive measurements.",
  );

/** Deliver every changed layout of a publication in one synchronous React
 * batch, so state updates from N callbacks commit (and lay out) once instead
 * of once per callback. */
function deliverLayouts(
  root: SceneRoot,
  committed: CommittedPlacements,
  callbacks: readonly LayoutDelivery[],
  current: () => boolean,
): void {
  const { deliveredLayouts } = committed;
  const due = callbacks.filter(({ id, rect }) => !sameRect(deliveredLayouts.get(id)?.local, rect));
  if (!due.length || !current()) return;
  root.runSync(() => {
    for (const { id, rect, callback } of due) {
      if (!current()) return;
      const placement = committed.placements.get(id)!;
      deliveredLayouts.set(id, placement);
      // The node's callback is the current one, though the plan may be older.
      const latest = placement.node?.props.layout?.onLayout;
      const listener =
        typeof latest === "function" ? (latest as (event: unknown) => void) : callback;
      try {
        const result: unknown = listener({
          nativeEvent: {
            layout: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
          },
        });
        if (result != null && (typeof result === "object" || typeof result === "function"))
          void Promise.resolve(result).catch(warnLayoutCallback);
      } catch {
        warnLayoutCallback();
      }
    }
  });
}
