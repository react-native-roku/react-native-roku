import type { SceneTreeElement } from "../../renderer/SceneRoot";
import type { SceneFields } from "../../scene/sceneGraph.types";
import type { AccessibilitySemantics } from "../accessibility";
import type { NativePlacement } from "../nativeHostContext";

/** The topmost painted modal of a walk. */
export interface ModalScope {
  readonly id: string;
  readonly paintPath: readonly number[];
}

/** SceneGraph sorts siblings by z-index, then authored order. A child paints
 * within its parent's position, not at a global z-index. */
export function paintedAbove(left: readonly number[], right: readonly number[]): boolean {
  for (let index = 0; index < Math.min(left.length, right.length); index++) {
    const difference = left[index] - right[index];
    if (!Number.isNaN(difference) && difference !== 0) return difference > 0;
  }
  return left.length >= right.length;
}

function inside(
  placements: ReadonlyMap<string, NativePlacement>,
  id: string,
  ancestor: string,
): boolean {
  let current: string | undefined = id;
  while (current !== undefined) {
    if (current === ancestor) return true;
    current = placements.get(current)?.parentID;
  }
  return false;
}

/** Block every placement outside the active modal from accessibility and
 * pointer input, and remember which of them contain the modal. */
export function applyModalScope(placements: Map<string, NativePlacement>, modal: ModalScope) {
  const scopeAncestors = new Set<string>();
  for (
    let id = placements.get(modal.id)?.parentID;
    id !== undefined;
    id = placements.get(id)?.parentID
  )
    scopeAncestors.add(id);
  for (const [id, placement] of placements) {
    if (inside(placements, id, modal.id)) continue;
    placements.set(id, {
      ...placement,
      accessibilityHidden: true,
      modalBlocked: true,
      containsActiveModalScope: scopeAncestors.has(id),
      pointerEvents: "none",
    });
  }
}

/** Native focus stays inside the active modal. */
export function blockFocusOutsideModal(
  fields: Map<SceneTreeElement, SceneFields>,
  placements: ReadonlyMap<string, NativePlacement>,
  modal: ModalScope,
) {
  for (const [entry, native] of fields) {
    const id = entry.props.layout?.id;
    if (typeof id === "string" && !inside(placements, id, modal.id) && native.focusable === true)
      fields.set(entry, { ...native, focusable: false });
  }
}

/** Resolve labelled-by and described-by against one fully exposed, unmodified
 * snapshot. Following a referenced node's own labelled-by again would chain
 * cycles and make names depend on native tree order. Hidden/modal-excluded
 * sources keep the host's explicit exposure boundary, independently of HTML naming. */
export function resolveRelationships(
  placements: Map<string, NativePlacement>,
  references: readonly string[],
) {
  const labelSources = new Map(
    [...placements].flatMap(([id, placement]) =>
      !placement.accessibilityHidden ? [[id, placement.accessibilityLabel ?? ""] as const] : [],
    ),
  );
  for (const id of references) {
    const placement = placements.get(id)!;
    const labels = placement.accessibility?.labelledBy.flatMap((target) => {
      const label = labelSources.get(target);
      return label ? [label] : [];
    });
    if (labels?.length)
      placements.set(id, {
        ...placement,
        accessibilityLabel: labels.join(" "),
        accessibility: { ...placement.accessibility!, label: labels.join(" ") },
      });
    const descriptions = placement.accessibility?.describedBy.flatMap((target) => {
      const value = labelSources.get(target);
      return value === undefined ? [] : [value];
    });
    if (descriptions?.length) {
      const current = placements.get(id)!;
      placements.set(id, {
        ...current,
        accessibility: { ...current.accessibility!, hint: descriptions.join(" ").trim() },
      });
    }
  }
}

/**
 * Accessible names from content text. A changed child marks its ancestry for
 * the walk; text is recomputed on that path while other children keep their
 * committed contribution.
 */
export function contentTextReader(
  labels: Map<SceneTreeElement, string> | undefined,
  retained: ((entry: SceneTreeElement) => string | undefined) | undefined,
) {
  const read = (entry: SceneTreeElement): string => {
    if (
      entry.hidden ||
      entry.props.layout?.accessibilityElementsHidden ||
      entry.props.layout?.importantForAccessibility === "no-hide-descendants"
    )
      return "";
    const authored = entry.props.layout?.accessibility as AccessibilitySemantics | undefined;
    if (authored?.label !== undefined) return authored.label;
    const scalar = entry.props.layout?.scalarText;
    if (typeof scalar === "string") return scalar.trim();
    return entry.children
      .map((child) =>
        child.kind === "text" ? (child.hidden ? "" : child.text) : contentText(child),
      )
      .join(" ")
      .trim();
  };
  const contentText = (entry: SceneTreeElement): string => {
    const known = labels?.get(entry) ?? retained?.(entry);
    if (known !== undefined) return known;
    const text = read(entry);
    labels?.set(entry, text);
    return text;
  };
  return contentText;
}
