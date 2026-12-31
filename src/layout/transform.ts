import { degraded } from "../host/degrade";
import type { SceneFields } from "../scene/sceneGraph.types";
import type { LayoutRect } from "./flexLayout";

/**
 * The scale, rotation, translation and center fields a style's `transform` and
 * `transformOrigin` give a view, or undefined when it has neither. The
 * committed fields and an early focus presentation both call this, so they
 * write the same values.
 */
export function styleTransformFields(
  style: { readonly transform?: unknown; readonly transformOrigin?: unknown },
  rect: LayoutRect,
): SceneFields | undefined {
  return style.transform != null || style.transformOrigin != null
    ? sceneTransform(style.transform ?? [], rect, style.transformOrigin)
    : undefined;
}

/** Roku draws 2D translation, scale and rotation; any other operation is left out. */
function skipped(key: string): void {
  degraded(
    "C03_TRANSFORM",
    `Transform ${key} is not a finite 2D translate, scale or rotate that Roku can draw; it is skipped.`,
    `C03_TRANSFORM:${key}`,
  );
}

/** Compose RN's ordered 2D transforms, then admit only matrices RSG can represent exactly. */
export function sceneTransform(value: unknown, rect: LayoutRect, origin?: unknown): SceneFields {
  if (!Array.isArray(value)) {
    degraded(
      "C03_TRANSFORM",
      "transform must be an array of operations; this one is ignored.",
      "C03_TRANSFORM:array",
    );
    value = [];
  }
  let a = 1,
    b = 0,
    c = 0,
    d = 1,
    x = 0,
    y = 0;
  for (const operation of value as unknown[]) {
    const keys = operation && typeof operation === "object" ? Object.keys(operation) : undefined;
    if (!keys || keys.length !== 1) {
      degraded(
        "C03_TRANSFORM",
        "Each transform entry needs exactly one operation; this entry is skipped.",
        "C03_TRANSFORM:entry",
      );
      continue;
    }
    const key = keys[0];
    const operand = (operation as Record<string, unknown>)[key];
    // The focused and resting states of a card often use a uniform scale.
    // A positive diagonal matrix has no rotation. Keep the determinant
    // division so the second axis rounds exactly as it does below.
    if (
      key === "scale" &&
      (value as unknown[]).length === 1 &&
      typeof operand === "number" &&
      operand > 1e-12 &&
      Number.isFinite(operand)
    ) {
      return {
        translation: [rect.x + 0, rect.y + 0],
        scale: [operand, (operand * operand) / operand],
        rotation: 0,
        scaleRotateCenter: transformOrigin(origin, rect.width, rect.height),
      };
    }
    let na = 1,
      nb = 0,
      nc = 0,
      nd = 1,
      nx = 0,
      ny = 0;
    if (typeof operand === "number" && Number.isFinite(operand)) {
      if (key === "translateX") nx = operand;
      else if (key === "translateY") ny = operand;
      else if (key === "scale") na = nd = operand;
      else if (key === "scaleX") na = operand;
      else if (key === "scaleY") nd = operand;
      else {
        skipped(key);
        continue;
      }
    } else if (
      (key === "translateX" || key === "translateY") &&
      typeof operand === "string" &&
      /^-?(?:\d+(?:\.\d+)?|\.\d+)%$/.test(operand) &&
      Number.isFinite(Number.parseFloat(operand))
    ) {
      const fraction = Number.parseFloat(operand) / 100;
      if (key === "translateX") nx = rect.width * fraction;
      else ny = rect.height * fraction;
    } else if (
      (key === "rotate" || key === "rotateZ") &&
      typeof operand === "string" &&
      /^-?(?:\d+(?:\.\d+)?|\.\d+)(?:deg|rad)$/.test(operand)
    ) {
      const angle = Number.parseFloat(operand) * (operand.endsWith("deg") ? Math.PI / 180 : 1);
      na = nd = Math.cos(angle);
      nb = Math.sin(angle);
      nc = -nb;
    } else {
      skipped(key);
      continue;
    }
    const nextX = a * nx + c * ny + x,
      nextY = b * nx + d * ny + y;
    [a, b, c, d, x, y] = [
      a * na + c * nb,
      b * na + d * nb,
      a * nc + c * nd,
      b * nc + d * nd,
      nextX,
      nextY,
    ];
  }
  const first = Math.hypot(a, b),
    second = Math.hypot(c, d),
    determinant = a * d - b * c;
  if (Math.abs(a * c + b * d) > 1e-8 * Math.max(1, first * second))
    degraded(
      "C03_TRANSFORM_SHEAR",
      "This ordered transform skews the view; Roku draws its rotation and scale without the skew.",
    );
  const rotation = first > 1e-12 ? Math.atan2(b, a) : second > 1e-12 ? Math.atan2(-c, d) : 0;
  const sx = first > 1e-12 ? first : second > 1e-12 ? determinant / second : 0;
  const sy = first > 1e-12 ? determinant / first : second;
  return {
    translation: [rect.x + x, rect.y + y],
    scale: [sx, sy],
    // SceneGraph measures counterclockwise angles in screen coordinates.
    rotation: rotation === 0 ? 0 : -rotation,
    scaleRotateCenter: transformOrigin(origin, rect.width, rect.height),
  };
}

/** RN's two-dimensional CSS/array origin, in the view's local coordinates. */
export function transformOrigin(
  value: unknown,
  width: number,
  height: number,
): readonly [number, number] {
  if (value == null) return [width / 2, height / 2];
  const parts: unknown[] =
    typeof value === "string" ? value.trim().split(/\s+/) : Array.isArray(value) ? [...value] : [];
  if (parts.length < 1 || parts.length > 3) {
    degraded(
      "C03_TRANSFORM_ORIGIN",
      "transformOrigin needs one to three coordinates; the view's center is used.",
      "C03_TRANSFORM_ORIGIN:count",
    );
    return [width / 2, height / 2];
  }
  if (parts.length === 3 && ![0, "0", "0px"].includes(parts.pop() as never))
    degraded(
      "C03_TRANSFORM_ORIGIN",
      "A transformOrigin depth needs a 3D renderer; the depth is ignored.",
      "C03_TRANSFORM_ORIGIN:depth",
    );
  if (parts.length === 1) {
    if (["top", "bottom"].includes(String(parts[0]))) parts.unshift("center");
    else parts.push("center");
  }
  if (["top", "bottom"].includes(String(parts[0])) || ["left", "right"].includes(String(parts[1])))
    parts.reverse();
  const coordinate = (part: unknown, size: number, start: string, end: string) => {
    if (part === start) return 0;
    if (part === end) return size;
    if (part === "center") return size / 2;
    if (typeof part === "number" && Number.isFinite(part)) return part;
    if (typeof part === "string" && /^-?(?:\d+(?:\.\d+)?|\.\d+)(?:%|px)?$/.test(part))
      return Number.parseFloat(part) * (part.endsWith("%") ? size / 100 : 1);
    degraded(
      "C03_TRANSFORM_ORIGIN",
      `transformOrigin coordinate ${String(part)} is not a number, a percentage or a keyword; the center of that axis is used.`,
      "C03_TRANSFORM_ORIGIN:coordinate",
    );
    return size / 2;
  };
  return [
    coordinate(parts[0], width, "left", "right"),
    coordinate(parts[1], height, "top", "bottom"),
  ];
}
