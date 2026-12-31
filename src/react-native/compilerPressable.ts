import type { ReactElement } from "react";
import type { LayoutStyle } from "../layout/flexLayout";
import type { NativePressableProps } from "./primitives";

const compilerStyles = new WeakSet<LayoutStyle>();
export type CompiledPressableKeys = readonly (keyof NativePressableProps)[];
const compilerProps = new WeakMap<object, CompiledPressableKeys>();

export function markPressableElement<T extends ReactElement>(
  element: T,
  keys: CompiledPressableKeys,
): T {
  compilerProps.set(element.props as object, keys);
  return element;
}
export function markPressableStyle<T extends LayoutStyle>(style: T): T {
  Object.freeze(style);
  compilerStyles.add(style);
  return style;
}
export function scalarPressableKeyOrder(props: object): CompiledPressableKeys | undefined {
  return compilerProps.get(props);
}
export function usesScalarPressableStyle(style: LayoutStyle): boolean {
  return compilerStyles.has(style);
}

// One entry for an inline native subtree. Preserve object identity for its
// packaged image, but compare a detached snapshot of the file and dimensions.
// Opaque, remote and accessor-backed sources stay on the normal React path.
function snapshotImage(source: unknown, inputs: unknown[]): boolean {
  if (typeof source === "string") return source.startsWith("pkg:/images/");
  if (!source || typeof source !== "object") return false;
  try {
    if (
      Object.getPrototypeOf(source) !== Object.prototype ||
      "headers" in source ||
      Object.keys(source).length !== 3
    )
      return false;
    const uri = Object.getOwnPropertyDescriptor(source, "uri")?.value;
    const width = Object.getOwnPropertyDescriptor(source, "width")?.value;
    const height = Object.getOwnPropertyDescriptor(source, "height")?.value;
    if (
      typeof uri !== "string" ||
      !uri.startsWith("pkg:/images/") ||
      typeof width !== "number" ||
      typeof height !== "number"
    )
      return false;
    inputs.push(uri, width, height);
    return true;
  } catch {
    return false;
  }
}

export function memoNativeView(render: (...args: unknown[]) => ReactElement, imageIndex: number) {
  let previous: unknown[] | undefined;
  let element: ReactElement;
  return (...args: unknown[]) => {
    const count = args.length;
    if (imageIndex >= 0 && !snapshotImage(args[imageIndex], args)) {
      previous = undefined;
      return render(...args);
    }
    let same = previous?.length === args.length;
    for (let i = 0; i < args.length; i++) {
      const value = args[i];
      if (
        i !== imageIndex &&
        value != null &&
        typeof value !== "string" &&
        typeof value !== "number" &&
        typeof value !== "boolean"
      ) {
        previous = undefined;
        args.length = count;
        return render(...args);
      }
      if (same && !Object.is(previous![i], value)) same = false;
    }
    if (same) return element;
    const next = render(...(args.length === count ? args : args.slice(0, count)));
    previous = args;
    element = next;
    return next;
  };
}
