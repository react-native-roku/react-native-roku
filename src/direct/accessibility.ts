import type { AccessibilitySemantics } from "../react-native/accessibility";
import type { NativePlacement } from "../react-native/nativeHostContext";
import type { PlacedElement } from "./placements";

type Dependency = PlacedElement | string;
type Watch = { node: PlacedElement; dependencies: Set<Dependency>; scopes: Set<PlacedElement> };
type Depend = (source: Dependency, scope?: boolean) => void;

function content(node: PlacedElement, depend?: Depend): string {
  depend?.(node);
  const p = node.publishedPlacement?.layout ?? node.props.layout;
  if (
    node.hidden ||
    p?.accessibilityElementsHidden ||
    p?.importantForAccessibility === "no-hide-descendants"
  )
    return "";
  if (p?.accessibility?.label !== undefined) return p.accessibility.label;
  if (typeof p?.scalarText === "string") return p.scalarText.trim();
  const parts: string[] = [];
  for (const child of node.children)
    parts.push(child.kind === "text" ? (child.hidden ? "" : child.text) : content(child, depend));
  return parts.join(" ").trim();
}

export function accessibleName(
  node: PlacedElement,
  get: (id: string) => NativePlacement | undefined,
  depend?: Depend,
) {
  const layout = node.publishedPlacement?.layout;
  let semantics = layout?.accessibility;
  let label = semantics?.label ?? layout?.accessibilityLabel;
  const refs = (ids: readonly string[], allowEmpty: boolean) => {
    const values: string[] = [];
    for (const id of ids) {
      depend?.(id);
      const source = get(id);
      const target = source?.node as PlacedElement | undefined;
      if (!target) continue;
      if (depend)
        for (let at: PlacedElement | undefined = target; at; at = at.parent) depend(at, true);
      if (source!.accessibilityHidden) continue;
      // Resolve the raw exposed source exactly once, even for self and mutual references.
      const value = content(target, depend);
      if (allowEmpty || value) values.push(value);
    }
    return values.length ? values.join(" ").trim() : undefined;
  };
  if (semantics?.labelledBy.length) {
    const value = refs(semantics.labelledBy, false);
    if (value !== undefined) {
      label = value;
      semantics = Object.assign({}, semantics, { label });
    }
  }
  if (semantics?.describedBy.length) {
    const hint = refs(semantics.describedBy, true);
    if (hint !== undefined) semantics = Object.assign({}, semantics, { hint });
  }
  return { semantics, label: label ?? content(node, depend) };
}

/** Only spoken views subscribe to their content, referenced IDs and exposure ancestors. */
export class SpeechChanges {
  private readonly watches = new Map<PlacedElement, Watch>();
  private readonly content = new Map<Dependency, Set<Watch>>();
  private readonly scopes = new Map<Dependency, Set<Watch>>();
  readonly pending = new Set<PlacedElement>();

  track(node: PlacedElement, get: (id: string) => NativePlacement | undefined) {
    this.forget(node);
    const watch: Watch = { node, dependencies: new Set(), scopes: new Set() };
    this.watches.set(node, watch);
    const depend: Depend = (source, scope) => {
      const index = scope ? this.scopes : this.content;
      let listeners = index.get(source);
      if (!listeners) index.set(source, (listeners = new Set()));
      listeners.add(watch);
      if (scope) watch.scopes.add(source as PlacedElement);
      else watch.dependencies.add(source);
    };
    for (let at: PlacedElement | undefined = node; at; at = at.parent) depend(at, true);
    depend(node);
    if (node.placementID && get(node.placementID)?.accessibilityHidden) return undefined;
    return accessibleName(node, get, depend);
  }
  changed(source: Dependency, exposure = false) {
    const listeners = (exposure ? this.scopes : this.content).get(source);
    if (listeners) for (const watch of listeners) this.pending.add(watch.node);
  }
  modalChanged() {
    for (const node of this.watches.keys()) this.pending.add(node);
  }
  forget(node: PlacedElement) {
    const watch = this.watches.get(node);
    if (!watch) return;
    this.watches.delete(node);
    for (const source of watch.dependencies) {
      const listeners = this.content.get(source)!;
      listeners.delete(watch);
      if (!listeners.size) this.content.delete(source);
    }
    for (const source of watch.scopes) {
      const listeners = this.scopes.get(source)!;
      listeners.delete(watch);
      if (!listeners.size) this.scopes.delete(source);
    }
  }
}

export type AccessibleName = { semantics?: AccessibilitySemantics; label: string };
