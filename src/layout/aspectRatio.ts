import { RokuHostError } from "../scene/sceneGraph.types";

const ratio =
  /^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)(?:\s*\/\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?))?$/i;

export function yogaAspectRatio(value: unknown): number {
  if (value == null || value === "auto") return NaN;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  const match = typeof value === "string" ? ratio.exec(value.trim()) : null;
  if (match) {
    const result = Number(match[1]) / (match[2] === undefined ? 1 : Number(match[2]));
    if (Number.isFinite(result) && result > 0) return result;
  }
  throw new RokuHostError("C03_LAYOUT_VALUE", "aspectRatio must be a number, ratio or auto");
}
