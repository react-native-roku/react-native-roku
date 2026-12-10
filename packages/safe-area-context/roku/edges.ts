/**
 * What `SafeAreaView` does to a style: the part of the native view that adds
 * the safe-area insets to the padding or the margin of each edge.
 *
 * The library sends `edges` as a record with all four edges, each "off",
 * "additive" (the authored value plus the inset) or "maximum" (the larger of the
 * two), and `mode` as "padding" or "margin". Nothing here imports react-native,
 * so node can test it.
 */
import type { EdgeInsets } from "./metrics.ts";

export type EdgeName = "top" | "right" | "bottom" | "left";
export type EdgeMode = "off" | "additive" | "maximum";
export type Mode = "padding" | "margin";
const EDGES: readonly EdgeName[] = ["top", "right", "bottom", "left"];
const EDGE_MODES: readonly string[] = ["off", "additive", "maximum"];

/** Called with a reason when a value could not be used. Nothing throws. */
export type Report = (key: string, message: string) => void;

/**
 * The mode of each edge. Missing `edges` means all four are additive, as in the
 * library. An array lists the additive edges, as the library's own prop type
 * allows. An unknown mode counts as "off".
 */
export function readEdges(edges: unknown, report: Report): Record<EdgeName, EdgeMode> {
  const result: Record<EdgeName, EdgeMode> = {
    top: "additive",
    right: "additive",
    bottom: "additive",
    left: "additive",
  };
  if (edges == null) return result;
  if (Array.isArray(edges)) {
    for (const edge of EDGES) result[edge] = edges.includes(edge) ? "additive" : "off";
    return result;
  }
  if (typeof edges !== "object") {
    report("edges", `edges must be a record or an array, not ${typeof edges}; no edge is used`);
    for (const edge of EDGES) result[edge] = "off";
    return result;
  }
  for (const edge of EDGES) {
    const mode = (edges as Record<string, unknown>)[edge];
    if (mode === undefined) result[edge] = "off";
    else if (typeof mode === "string" && EDGE_MODES.includes(mode)) result[edge] = mode as EdgeMode;
    else {
      report(
        `edge-mode:${edge}`,
        `edges.${edge} is ${JSON.stringify(mode)}, not off, additive or maximum; the edge is off`,
      );
      result[edge] = "off";
    }
  }
  return result;
}

/** "padding" unless the library said "margin". */
export function readMode(mode: unknown, report: Report): Mode {
  if (mode === undefined || mode === "padding") return "padding";
  if (mode === "margin") return "margin";
  report("mode", `mode ${JSON.stringify(mode)} is not padding or margin; padding is used`);
  return "padding";
}

const capital = (edge: EdgeName) => edge[0].toUpperCase() + edge.slice(1);
const AXIS: Record<EdgeName, "Vertical" | "Horizontal"> = {
  top: "Vertical",
  bottom: "Vertical",
  left: "Horizontal",
  right: "Horizontal",
};
const START_END: Record<EdgeName, readonly string[] | null> = {
  top: null,
  bottom: null,
  left: ["Start", "InlineStart"],
  right: ["End", "InlineEnd"],
};

/**
 * The style entries that add `insets` to the authored padding or margin of
 * `style` (already flattened), or null when nothing changes. The entries are
 * per-edge (`paddingTop`), which win over `paddingVertical` and `padding`.
 *
 * An edge whose authored value is not a number (a percentage, "auto") cannot be
 * added to; it is left as authored and reported once. So is an edge authored with
 * start or end, which would win over the left or right entry written here.
 */
export function insetStyle(
  style: Readonly<Record<string, unknown>> | null | undefined,
  mode: Mode,
  edges: Readonly<Record<EdgeName, EdgeMode>>,
  insets: EdgeInsets,
  report: Report,
): Record<string, number> | null {
  const authored = style ?? {};
  const changes: Record<string, number> = {};
  for (const edge of EDGES) {
    const how = edges[edge];
    if (how === "off") continue;
    const inset = insets[edge];
    // An unknown inset cannot be added; the platform guarantees finite values >= 0.
    if (!(typeof inset === "number" && Number.isFinite(inset) && inset >= 0)) continue;
    const key = `${mode}${capital(edge)}`;
    const startEnd = (START_END[edge] ?? []).find(
      (suffix) => authored[`${mode}${suffix}`] !== undefined,
    );
    if (startEnd) {
      if (inset !== 0)
        report(
          `${mode}-${startEnd}`,
          `${mode}${startEnd} is authored, so the ${edge} inset is not added to it; use ${key} instead`,
        );
      continue;
    }
    const value = authored[key] ?? authored[`${mode}${AXIS[edge]}`] ?? authored[mode] ?? 0;
    if (typeof value !== "number" || !Number.isFinite(value)) {
      if (inset !== 0)
        report(
          `${mode}-relative`,
          `${key} is ${JSON.stringify(value)}, which an inset cannot be added to; the ${edge} inset is not applied (use a number of points)`,
        );
      continue;
    }
    const result = how === "maximum" ? Math.max(value, inset) : value + inset;
    if (result !== value) changes[key] = result;
  }
  return Object.keys(changes).length > 0 ? changes : null;
}
