import type { SceneTreeElement } from "../renderer/sceneElements";
import type { LayoutStyle } from "./flexLayout";
import { layoutText, type TextMetricProvider } from "./textLayout";
import { degraded } from "../host/degrade";
import { RokuHostError } from "../scene/sceneGraph.types";
export interface InlineTextRun {
  readonly text: string;
  readonly style: LayoutStyle;
}
export function inlineTextRuns(
  node: SceneTreeElement,
  inherited: LayoutStyle = {},
  nested = false,
): InlineTextRun[] {
  const textNode = ["label", "multiStyleLabel", "inlineText", "poster"].includes(node.type);
  if (!textNode) {
    if (!nested) throw new RokuHostError("C04_INLINE_CONTENT", "Inline text admits text runs only");
    degraded(
      "C04_INLINE_ATTACHMENT",
      "A native view inside Text cannot draw inline on Roku. Its text descendants are kept.",
    );
  }
  const style = textNode
      ? {
          ...inherited,
          ...((node.props.layout?.style as LayoutStyle) ?? {}),
        }
      : inherited,
    runs: InlineTextRun[] = [];
  const scalar = node.props.layout?.scalarText;
  if (typeof scalar === "string" && scalar !== "") return [{ text: scalar, style }];
  for (const child of node.children) {
    if (child.kind === "text") {
      if (!child.hidden) runs.push({ text: child.text, style });
    } else if (!child.hidden) runs.push(...inlineTextRuns(child, style, true));
  }
  return runs;
}
export function measureInlineText(
  runs: readonly InlineTextRun[],
  text: TextMetricProvider,
  maximumWidth: number | undefined,
  numberOfLines: number,
  raster = false,
) {
  let width = 0,
    height = 0;
  for (const [index, run] of runs.entries()) {
    if (
      !raster &&
      (Number(run.style.letterSpacing ?? 0) ||
        run.style.textShadowColor != null ||
        run.style.textShadowRadius != null)
    )
      degraded(
        "C04_INLINE_RASTER",
        "Tracked or shadowed mixed text needs the multi-run raster adapter, which is not installed; its runs are drawn without letter spacing or shadow.",
      );
    if (run.text.includes("\n"))
      degraded(
        "C04_INLINE_WRAP",
        "Mixed text on a single line has no line shaping; it is drawn on one line.",
        "C04_INLINE_WRAP:newline",
      );
    const metrics = text.metrics(run.style);
    width += raster
      ? layoutText(run.text, run.style, metrics, Infinity, 1).width +
        (index < runs.length - 1 ? Number(run.style.letterSpacing ?? 0) : 0)
      : metrics.width(run.text);
    height = Math.max(height, Number(run.style.lineHeight ?? metrics.lineHeight));
  }
  if (
    (raster || numberOfLines !== 1) &&
    maximumWidth != null &&
    Math.fround(width) > Math.fround(maximumWidth)
  )
    degraded(
      "C04_INLINE_WRAP",
      "Mixed text wider than its box has no line shaping; it is drawn on one line and clipped to the box.",
      "C04_INLINE_WRAP:wide",
    );
  return { width: Math.min(width, maximumWidth ?? Infinity), height };
}
