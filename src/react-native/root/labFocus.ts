import type { PlacementRegistry } from "../../direct/engine.types";
import type { NativePlacement } from "../nativeHostContext";

import { activeSpatialIDs } from "./spatialActive";
export type LabFocusMode = "native" | "selected-button" | "spatial-navigation";

/** A lab build reports the RN identity and a stable selector from the committed tree. */
export function observeLabFocus(
  mode: LabFocusMode,
  placements: PlacementRegistry,
  nativeFocus: string | null,
) {
  const visible = (p: NativePlacement) =>
    p.visible !== false && !p.accessibilityHidden && !p.modalBlocked;
  const relevant = (p: NativePlacement) =>
    mode === "native" ? p.focusable : p.accessibility?.role === "button";
  const selector = (p: NativePlacement) =>
    String(p.node?.props.layout?.testID || p.accessibilityLabel || "").trim();
  let active: readonly [string, NativePlacement] | undefined;
  if (mode === "native") {
    const p = nativeFocus && placements.get(nativeFocus);
    if (p && visible(p)) active = [nativeFocus, p];
  } else if (mode === "spatial-navigation") {
    for (const id of activeSpatialIDs()) {
      const p = placements.get(id);
      if (!p || !visible(p)) continue;
      if (active) return null;
      active = [id, p];
    }
  } else {
    // Spatial navigation exposes its logical focus as the selected accessible button.
    // A selected tab or two simultaneously selected roots cannot establish that focus.
    for (const entry of placements) {
      const p = entry[1];
      if (visible(p) && relevant(p) && p.accessibility?.state.selected === true) {
        if (active) return null;
        active = entry;
      }
    }
  }
  if (!active) return null;
  const [id, p] = active;
  const name = selector(p);
  if (name) {
    for (const [otherID, other] of placements) {
      if (otherID !== id && visible(other) && relevant(other) && selector(other) === name)
        return { id, selector: id };
    }
  }
  return { id, selector: name || id };
}

/** A lab subscribes through the root's existing commit and input observations. */
export function labFocusReporter(
  mode: LabFocusMode,
  read: () => PlacementRegistry,
  nativeFocus: () => string | null,
) {
  let previous: string | undefined;
  return () => {
    const message = JSON.stringify({ mode, focus: observeLabFocus(mode, read(), nativeFocus()) });
    if (message !== previous) {
      previous = message;
      console.log("RNR_LAB_FOCUS", message);
    }
  };
}
