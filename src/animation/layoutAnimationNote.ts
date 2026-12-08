import { degraded } from "../host/degrade";

/** Says once in development that layout animations are not drawn. */
export const noteLayoutAnimation = (): void =>
  degraded(
    "C06_LAYOUT_ANIMATION",
    "Layout animations (entering, exiting, layout) are not drawn on Roku; views appear, disappear and move at once.",
  );
