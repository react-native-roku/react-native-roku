import { automaticDisqualification } from "../automaticFocusPresentation";
import type { SceneTreeElement } from "../../renderer/sceneElements";
import type { SceneFields } from "../../scene/sceneGraph.types";

declare const __DEV__: boolean;

/**
 * Development-only hints about focus moves that React has to draw. Every call
 * site and every function here checks `__DEV__`, so a production bundle drops
 * the strings and a production run never reaches this code.
 */
const guide = "docs/tv-focus-performance.md";
/** Hints in total, and so the most that can reach the console. */
const maxHints = 12;
const reported = new Set<string>();

/** @internal Simulate a new page's hint budget without reloading the renderer. */
export function resetFocusHintsForTests(): void {
  reported.clear();
}

const development = () => typeof __DEV__ !== "undefined" && __DEV__;

function once(key: string, message: string): void {
  if (reported.size >= maxHints || reported.has(key)) return;
  reported.add(key);
  console.warn(`react-native-roku: ${message}`);
}

/**
 * A directional move could not be presented because a card's style function does
 * not qualify. Names the card, the move's side and the reason, once per reason
 * and card.
 */
export function hintStyleNotPresented(card: SceneTreeElement, side: "gaining" | "losing"): void {
  if (!development()) return;
  const layout = card.props.layout;
  const reason = automaticDisqualification(layout?.view);
  if (!reason || typeof layout?.id !== "string") return;
  const id = layout.id;
  const subject = side === "gaining" ? `focus on "${id}"` : `focus leaving "${id}"`;
  const drawn = `${subject} is drawn after React renders because`;
  const early = "only backgroundColor, opacity and scale are drawn early";
  let clause: string;
  let key: string;
  if (reason.kind === "hovered") {
    key = "hovered";
    clause = "its style function reads hovered; read only focused to draw it early";
  } else if (reason.kind === "threw") {
    key = "threw";
    clause = `its style function threw (${reason.message}); it is called with focused true and false, so it must not throw for either`;
  } else if (reason.values === "color") {
    key = "backgroundColor";
    clause = `its backgroundColor is not a color in both the focused and the resting style; ${early}`;
  } else if (reason.values === "opacity") {
    key = "opacity";
    clause = `its opacity is not a number in both the focused and the resting style; ${early}`;
  } else if (reason.values === "transform") {
    key = "transform";
    clause = `its transform is not a scale, scaleX or scaleY list in both the focused and the resting style; ${early}`;
  } else {
    key = reason.prop;
    clause = `its focused style also changes ${reason.prop}; ${early}`;
  }
  once(`${id}\0${key}`, `${drawn} ${clause}. See ${guide}`);
}

/**
 * A focus move's React commit changed the text of a Text while the card that
 * gained focus has no `tvFocusPresentation.label`. Once per Text.
 */
export function hintTitleNotPresented(titleID: string, targetID: string): void {
  if (!development()) return;
  once(
    `title\0${titleID}`,
    `a Text changed after focus moved to "${targetID}", so its new text is drawn after React renders. Pass tvFocusPresentation={{ label: { nativeID, text } }} on the Pressable to draw it early. See ${guide}#move-a-title-with-focus`,
  );
}

/**
 * The id of a Text whose text this commit changed, if any. `before` holds the
 * committed walk's prepared fields; `planned` the commit's planned ones (all of
 * them, or only the changed ones for a sparse walk).
 */
export function changedTitle(
  planned: ReadonlyMap<SceneTreeElement, SceneFields>,
  before: ReadonlyMap<SceneTreeElement, SceneFields> | undefined,
): string | undefined {
  if (!development() || !before) return undefined;
  for (const [node, fields] of planned) {
    if (node.type !== "label" || typeof fields.text !== "string") continue;
    const id = node.props.layout?.id;
    const previous = before.get(node)?.text;
    if (typeof id === "string" && typeof previous === "string" && previous !== fields.text)
      return id;
  }
  return undefined;
}
