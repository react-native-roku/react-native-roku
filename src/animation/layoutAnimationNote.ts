import { degraded } from "../host/degrade";

/** Completion handlers for keyframes whose layout change is applied immediately. */
export const keyframeCompletions = new WeakMap<object, (finished: boolean) => void>();

/** Says once in development that layout animations are not drawn. */
export const noteLayoutAnimation = (): void =>
  degraded(
    "C06_LAYOUT_ANIMATION",
    "Layout animations (entering, exiting, layout) are not drawn on Roku; views appear, disappear and move at once.",
  );
