import type {
  CommittedGeometry,
  NativeCommitRoot,
  PlacementSource,
  RootLifetime,
} from "../../direct/engine.types";
import { canSubmitFocusPresentation } from "../../renderer/fieldWriter";
import type { NativeRootOptions } from "../nativeRoot.types";
import { layoutPresentedLabel, type PresentedLabel } from "../../layout/nativeNodeFields";
import type { FocusDirection, NativeOverrides } from "./nativeOverrides";

/** Wait this long after focus settles before the first neighbour. */
export const prefetchSettleDelay = 32;
/** Wait this long between neighbours so a key can be handled between them. */
export const prefetchSliceDelay = 4;
const directions: readonly FocusDirection[] = ["right", "down", "left", "up"];

export interface LabelPrefetchContext<Geometry extends CommittedGeometry> {
  readonly options: NativeRootOptions;
  readonly committed: PlacementSource<Geometry>;
  readonly presentedLabel: (walk: Geometry, id: string) => PresentedLabel | undefined;
  readonly lifetime: RootLifetime;
  readonly overrides: Pick<NativeOverrides, "empty">;
  readonly paint: { readonly settled: boolean };
  readonly root: () => NativeCommitRoot;
  /** The card a key in this direction would move focus to, from the committed
   * placements. It requests nothing and touches no native state. */
  readonly destination: (id: string, direction: FocusDirection) => string | undefined;
  /** The app is in the foreground and the root is mounted. */
  readonly allowed: () => boolean;
}

/**
 * Lays out, in idle time, the presentation title of each card that an arrow key
 * would reach from the focused card, so the next key finds the text in the
 * font's paragraph cache. It starts once focus has settled and then lays out one
 * neighbour per timer turn. Any key, focus request, commit, retirement or change
 * of focus cancels it, and it never runs while a commit is being prepared. It
 * only fills the paragraph cache: no native field is written and no focus moves.
 */
export function createLabelPrefetch<Geometry extends CommittedGeometry>(
  context: LabelPrefetchContext<Geometry>,
) {
  const { options, committed, lifetime } = context;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const cancel = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };

  /** Focus is observed and still, and the committed tree is the one a key
   * would present from. */
  const settled = (source: string) => {
    const input = options.input;
    return (
      !lifetime.retired &&
      context.allowed() &&
      input !== undefined &&
      input.focusedID === source &&
      !input.inputPending &&
      context.paint.settled &&
      context.overrides.empty &&
      committed.walk?.retained !== undefined &&
      canSubmitFocusPresentation(context.root())
    );
  };

  const layoutNeighbour = (source: string, direction: FocusDirection) => {
    const walk = committed.walk;
    const target = context.destination(source, direction);
    const label = target
      ? committed.placements.get(target)?.node?.props.layout?.focusPresentation?.label
      : undefined;
    if (!walk || !label || typeof label.text !== "string") return;
    const plan = context.presentedLabel(walk, label.nativeID);
    if (plan) layoutPresentedLabel(plan, label.text);
  };

  const slice = (source: string, index: number) => {
    timer = undefined;
    // Whatever stopped this run starts it again when it finishes.
    if (!settled(source)) return;
    try {
      layoutNeighbour(source, directions[index]);
    } catch {
      // The key that needs this layout reports its own failure.
    }
    if (index + 1 < directions.length)
      timer = setTimeout(() => slice(source, index + 1), prefetchSliceDelay);
  };

  return {
    cancel,
    /** Start again after input, a commit or an observation, from a quiet state. */
    schedule() {
      RNR_DIRECT: if ((committed as { focusTitleCount?: number }).focusTitleCount === 0) {
        if (timer !== undefined) cancel();
        return;
      }
      cancel();
      const source = options.input?.focusedID;
      if (lifetime.retired || !source) return;
      timer = setTimeout(() => slice(source, 0), prefetchSettleDelay);
    },
  };
}
