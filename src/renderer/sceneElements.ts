import type { ReactNode } from "react";
import type { LayoutStyle } from "../layout/flexLayout";
import type { NativeLayout } from "../react-native/nativeLayout";
import {
  RokuHostError,
  type SceneFields,
  type SceneFieldListener,
  type SceneNodeRef,
} from "../scene/sceneGraph.types";

export interface SceneElementProps {
  readonly children?: ReactNode;
  readonly fields?: SceneFields;
  readonly events?: Readonly<Record<string, SceneFieldListener>>;
  readonly layout?: NativeLayout;
  readonly backgroundFields?: SceneFields;
}

/** View and Pressable emit paint last for React and draw it behind their content.
 * This ordering hint is private to the renderer's own decorations. */
export interface PaintElementProps extends SceneElementProps {
  readonly layout?: NativeLayout & { readonly behindContent?: true };
}

export interface SceneTreeElement {
  readonly kind: "element";
  readonly hidden?: boolean;
  readonly type: string;
  readonly props: SceneElementProps;
  readonly handle: SceneHandle;
  /** The element it is a child of, if that is an element. */
  readonly parent?: SceneTreeElement;
  readonly children: readonly (
    SceneTreeElement | { readonly kind: "text"; readonly text: string; readonly hidden: boolean }
  )[];
}

export interface SceneHandle {
  readonly nativeRef: SceneNodeRef | null;
}

export const sceneReferences = new WeakMap<object, SceneHandle>();

// Plain group paint has the same placement and lifetime as a decoration
// child, without scheduling a separate React element for every style callback.
export const plainBackgroundLayout = Object.freeze({ decoration: "background" });
// A square-corner Image poster paints inside its semantic wrapper.
export const plainImageLayout = Object.freeze({ decoration: "background" });

/** Text that the renderer draws as one bitmap: a poster of a single text style. */
export function isRasterText(node: SceneTreeElement): boolean {
  const layout = node.props.layout;
  return node.type === "poster" && layout?.textRaster === true && !layout.inlineRaster;
}

export function sceneNodeReference(handle: SceneHandle): Readonly<Record<string, unknown>> {
  const token = Object.freeze({});
  sceneReferences.set(token, handle);
  return token;
}
export function resolveReferences(value: unknown): unknown {
  if (!value || typeof value !== "object") return value;
  const handle = sceneReferences.get(value);
  if (handle) {
    const ref = handle.nativeRef;
    if (!ref)
      throw new RokuHostError("TREE_REFERENCE", "A field references an unrealized scene node");
    return ref;
  }
  if (Array.isArray(value)) {
    const array = new Array<unknown>(value.length);
    for (let index = 0; index < array.length; index++) {
      if (!(index in value)) continue;
      const item: unknown = value[index];
      array[index] = item && typeof item === "object" ? resolveReferences(item) : item;
    }
    return array;
  }
  if ("id" in value && "type" in value) return value;
  const entries = Object.entries(value);
  for (const entry of entries) {
    const item: unknown = entry[1];
    if (item && typeof item === "object") entry[1] = resolveReferences(item);
  }
  return Object.fromEntries(entries);
}

/**
 * The identity of an element in the committed placements. It is the element's
 * `nativeID`, except for a view whose `nativeID` another mounted view already
 * had: that one is placed and given its SceneGraph node id under a suffixed id,
 * so the first view keeps the id that relations and `findNodeHandle` use.
 */
export const duplicateIds = new WeakMap<SceneTreeElement, string>();
export const placementId = (element: SceneTreeElement): string | undefined =>
  duplicateIds.get(element) ?? (element.props.layout?.id as string | undefined);

export const generatedFields = new WeakSet<SceneFields>();

// A native refresh can observe app style values still borrowed by a live view.
export const authoredStyles = /*#__PURE__*/ new WeakSet<LayoutStyle>();

/** Renderer-owned scalar inputs, detached from application objects. */
export function generatedSceneFields<T extends Readonly<Record<string, boolean | number | string>>>(
  fields: T,
): T {
  generatedFields.add(fields);
  return Object.freeze(fields);
}

/** These generated host nodes carry immutable scalar native inputs. */
export function hasGeneratedSceneFields(node: SceneTreeElement): boolean {
  const { fields, events } = node.props;
  return (
    !!fields &&
    generatedFields.has(fields) &&
    (!events || Object.isFrozen(events)) &&
    (node.type === "group" ||
      node.type === "rectangle" ||
      node.type === "label" ||
      (node.type === "poster" && node.props.layout === plainImageLayout) ||
      isRasterText(node))
  );
}
