import type { LayoutRect, LayoutStyle } from "./flexLayout";
import {
  layoutText,
  type EllipsizeMode,
  type TextLayout,
  type TextMetrics,
  type TextMetricProvider,
} from "./textLayout";
import type { SceneTreeElement } from "../renderer/sceneElements";
import { RokuHostError, type SceneFields, type SceneValue } from "../scene/sceneGraph.types";
import { degraded } from "../host/degrade";
import { rokuColor } from "../react-native/styleSheet";
import { styleTransformFields } from "./transform";
import { sceneNodeReference } from "../renderer/sceneElements";
import { inlineTextRuns } from "./inlineText";
import { layoutInlineParagraph } from "./inlineParagraph";

export function labelText(node: SceneTreeElement): string {
  const scalar = node.props.layout?.scalarText;
  if (typeof scalar === "string") return scalar;
  if (node.props.layout?.plainInlineText)
    return inlineTextRuns(node)
      .map((run) => run.text)
      .join("");
  if (node.children.some((child) => child.kind === "element"))
    throw new RokuHostError("C04_TEXT_RUNS", "Nested styled text requires an inline-text renderer");
  return node.children.length
    ? node.children
        .map((child) => (child.kind === "text" && !child.hidden ? child.text : ""))
        .join("")
    : String(node.props.fields?.text ?? "");
}

const escapeMarkup = (value: string) =>
  value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/**
 * Fields for one native MultiStyleLabel line. Roku takes the line's ascent
 * from the label's `default` drawing style, or from its large system font
 * when there is none, which drew mixed text about 14 px below its box. It also
 * lays runs out at the screen's scale and ellipsized text that measured exactly
 * its width. The SDK breaks and truncates lines itself, so each label declares
 * only its own runs' styles, uses the tallest of them as `default`, and gets one
 * spare pixel per run. Centered and right-aligned labels move back by the spare
 * width (`shift`) so their text stays where it was measured.
 */
function mixedLabelFields(
  runs: readonly { readonly text: string; readonly style: LayoutStyle }[],
  fallback: LayoutStyle,
  keyOf: (style: LayoutStyle) => string,
  styleOf: (style: LayoutStyle) => SceneValue,
  lineHeightOf: (style: LayoutStyle) => number,
  width: number,
  align: string,
) {
  const drawingStyles: Record<string, SceneValue> = {};
  let tallest = fallback,
    tallestHeight = -Infinity;
  for (const run of runs) {
    drawingStyles[keyOf(run.style)] = styleOf(run.style);
    const height = lineHeightOf(run.style);
    if (height > tallestHeight) {
      tallest = run.style;
      tallestHeight = height;
    }
  }
  drawingStyles.default = styleOf(tallest);
  const spare = Math.max(1, runs.length);
  return {
    text: runs
      .map((run) => {
        const key = keyOf(run.style);
        return `<${key}>${escapeMarkup(run.text)}</${key}>`;
      })
      .join(""),
    drawingStyles,
    width: width + spare,
    shift: align === "center" ? spare / 2 : align === "right" ? spare : 0,
    fontHeight: tallestHeight,
  };
}

/** Distinct drawing-style keys in first-use order, and their native styles. */
function drawingStyleKeys(text: TextMetricProvider) {
  const keys = new Map<LayoutStyle, string>(),
    heights = new Map<LayoutStyle, number>();
  return {
    keyOf(style: LayoutStyle) {
      let key = keys.get(style);
      if (key === undefined) keys.set(style, (key = `s${keys.size}`));
      return key;
    },
    styleOf(style: LayoutStyle): SceneValue {
      const uri = text.fontAsset?.(style);
      if (!uri)
        throw new RokuHostError(
          "C04_INLINE_FONT",
          "Mixed text requires the exact packaged font URI",
        );
      return {
        fontUri: uri,
        fontSize: text.fontSize?.(style) ?? Number(style.fontSize ?? 14),
        color: rokuColor(style.color ?? "white"),
      };
    },
    lineHeightOf(style: LayoutStyle) {
      let height = heights.get(style);
      if (height === undefined) heights.set(style, (height = text.metrics(style).lineHeight));
      return height;
    },
  };
}

function usesPackagedMonospace(
  runs: readonly { readonly style: LayoutStyle }[],
  text: TextMetricProvider,
) {
  return (
    text.hasFont?.("monospace") === true && runs.some((run) => run.style.fontFamily === "monospace")
  );
}

export interface MeasuredLabel {
  readonly width: number | undefined;
  readonly lineHeight: number;
  readonly layout: TextLayout;
}

export function isMaterialSymbol(node: SceneTreeElement) {
  return (
    node.type === "label" &&
    String((node.props.layout?.style as LayoutStyle | undefined)?.fontFamily).startsWith(
      "MaterialSymbols_",
    )
  );
}

export function sharesCenteredSymbolRow(node: SceneTreeElement) {
  const row = node.parent;
  const rowStyle = row?.props.layout?.style as LayoutStyle | undefined;
  return (
    row &&
    rowStyle?.flexDirection === "row" &&
    rowStyle.alignItems === "center" &&
    rowStyle.justifyContent === "center" &&
    !isMaterialSymbol(node) &&
    row.children.some(
      (child) =>
        child.kind === "element" &&
        child.handle !== node.handle &&
        !child.hidden &&
        (isMaterialSymbol(child) ||
          child.children.some(
            (symbol) => symbol.kind === "element" && !symbol.hidden && isMaterialSymbol(symbol),
          )),
    )
  );
}

function applyMixedLabelFields(
  node: SceneTreeElement,
  style: LayoutStyle,
  rect: LayoutRect,
  text: TextMetricProvider,
  fields: Record<string, SceneValue>,
) {
  const runs = inlineTextRuns(node),
    keys = drawingStyleKeys(text),
    align = String(style.textAlign ?? "left");
  const label = mixedLabelFields(
    runs,
    runs[0]?.style ?? style,
    keys.keyOf,
    keys.styleOf,
    keys.lineHeightOf,
    rect.width,
    align,
  );
  fields.text = label.text;
  fields.drawingStyles = label.drawingStyles;
  fields.width = label.width;
  if (label.shift && Array.isArray(fields.translation)) {
    const [x, y] = fields.translation as [number, number];
    fields.translation = [x - label.shift, y];
  }
  fields.wrap = false;
  fields.numLines = 1;
  fields.maxLines = 1;
  fields.ellipsisText = "…";
  fields.horizAlign = String(style.textAlign ?? "left");
  fields.vertAlign = "top";
}

export function nativeNodeFields(
  node: SceneTreeElement,
  style: LayoutStyle,
  rect: LayoutRect,
  text: TextMetricProvider,
  measuredLabel?: MeasuredLabel,
): SceneFields {
  const content =
    node.type === "video" || node.type === "audio"
      ? node.children.find((child) => child.kind === "element" && child.type === "contentNode")
      : undefined;
  const mediaFields: SceneFields =
    node.type === "video" || node.type === "audio"
      ? { content: content?.kind === "element" ? sceneNodeReference(content.handle) : null }
      : {};
  if (node.props.layout?.resource) return mediaFields;
  const fields: Record<string, SceneValue> = {
    ...mediaFields,
    translation: [rect.x, rect.y],
    visible: style.display !== "none",
  };
  if (typeof style.opacity === "number") fields.opacity = style.opacity;
  const overflow = style.overflow;
  if (overflow === "hidden" || overflow === "scroll")
    fields.clippingRect = [0, 0, rect.width, rect.height];
  const transformed = styleTransformFields(style, rect);
  if (transformed) Object.assign(fields, transformed);
  if (
    ["rectangle", "poster", "label", "multiStyleLabel", "video", "RNRAnimatedImage"].includes(
      node.type,
    )
  ) {
    if (rect.width <= 0 || rect.height <= 0) fields.visible = false;
    fields.width = rect.width;
    fields.height = rect.height;
  }
  const effect = node.children.find((child) => child.kind === "element" && child.type === "effect");
  if (effect?.kind === "element") fields.effect = sceneNodeReference(effect.handle);
  if (node.type === "label") {
    if (style.letterSpacing != null && style.letterSpacing !== 0)
      degraded(
        "C04_LETTER_SPACING",
        "Letter spacing needs a glyph-run renderer, which this text does not have; the line is drawn whole, without spacing.",
        "C04_LETTER_SPACING:label",
      );
    const metrics = text.metrics(style);
    const value =
      measuredLabel &&
      Object.is(measuredLabel.width, rect.width) &&
      Object.is(measuredLabel.lineHeight, metrics.lineHeight)
        ? measuredLabel.layout
        : layoutText(
            labelText(node),
            style,
            metrics,
            rect.width,
            Number(node.props.layout?.numberOfLines ?? 0),
            node.props.layout?.ellipsizeMode as EllipsizeMode | undefined,
          );
    fields.text = value.text;
    fields.color = rokuColor(style.color ?? "white");
    fields.horizAlign =
      typeof style.textAlign === "string" && style.textAlign !== "auto" ? style.textAlign : "left";
    fields.vertAlign = "top";
    fields.wrap = true;
    fields.numLines = value.lines.length;
    fields.lineSpacing = 0;
    if (typeof style.lineHeight === "number") {
      fields.lineSpacing = style.lineHeight - metrics.lineHeight;
      // Yoga owns the authored line box. Keep glyphs visible when Roku's
      // native font line box extends beyond that height.
      fields.displayPartialLines = true;
      if (value.lines.length === 1 && fields.lineSpacing > 0 && sharesCenteredSymbolRow(node))
        fields.translation = [rect.x, rect.y + fields.lineSpacing / 2];
    }
    const font = text.nativeLabelFont?.(style) ?? text.font?.(style);
    if (font) fields.font = font;
  }
  if (node.type === "multiStyleLabel") applyMixedLabelFields(node, style, rect, text, fields);
  if (node.type === "inlineText" && (rect.width <= 0 || rect.height <= 0)) fields.visible = false;
  return fields;
}

/** A paragraph is a measured group of one-line native styled labels. Keeping
 * each line independent preserves authored line heights without inventing a
 * MultiStyleLabel lineSpacing field. Nested React Text nodes stay virtual. */
export function nativeInlineTextLines(
  node: SceneTreeElement,
  style: LayoutStyle,
  rect: LayoutRect,
  text: TextMetricProvider,
): readonly SceneFields[] {
  if (rect.width <= 0 || rect.height <= 0) return [];
  const runs = inlineTextRuns(node);
  const layout = layoutInlineParagraph(
    runs,
    text,
    rect.width,
    Number(node.props.layout?.numberOfLines ?? 0),
  );
  // Keys follow the paragraph's first use of each style, so a style keeps its
  // key on every line and across edits. Every run needs its exact font, even
  // one that truncation leaves off screen.
  const keys = drawingStyleKeys(text);
  for (const run of runs) {
    keys.keyOf(run.style);
    keys.styleOf(run.style);
  }
  const align = String(style.textAlign === "auto" ? "left" : (style.textAlign ?? "left"));
  return layout.lines.flatMap((line) => {
    const standaloneRuns = line.runs.length > 1 && usesPackagedMonospace(line.runs, text);
    const label = mixedLabelFields(
      line.runs,
      runs[0]?.style ?? style,
      keys.keyOf,
      keys.styleOf,
      keys.lineHeightOf,
      rect.width,
      align,
    );
    // Split extra leading above and below a single styled run. Leave mixed
    // fonts and compressed lines on their existing native baseline.
    const leading = line.runs.length === 1 ? Math.max(0, line.height - label.fontHeight) : 0;
    const fields = {
      translation: [0 - label.shift, line.y + leading / 2],
      width: label.width,
      height: line.paintHeight,
      text: label.text,
      drawingStyles: label.drawingStyles,
      wrap: false,
      numLines: 1,
      maxLines: 1,
      ellipsisText: "…",
      horizAlign: align,
      vertAlign: "top",
    };
    if (!standaloneRuns) return [fields];

    // SceneGraph can use the right text but collapse the gap where a styled
    // run begins with a space. Lay out each run at its measured origin so the
    // whitespace remains part of the advance regardless of native trimming.
    const density = text.displayScale ?? 1;
    const measured = line.runs.map((run) => {
      const metrics = text.metrics(run.style);
      const advance = metrics.labelWidth ?? metrics.width;
      const leading = run.text.match(/^ +/)?.[0] ?? "";
      const trailing = run.text.match(/ +$/)?.[0] ?? "";
      return {
        run,
        advance: advance(run.text),
        leading: advance(leading),
        trailing: advance(trailing),
        // Reserve one full code column and a clear pixel for the ink edge.
        codeGap:
          run.style.fontFamily === "monospace"
            ? (Math.ceil(advance(" ") * density) + 1) / density
            : 0,
        value: run.text.replace(/^ +| +$/g, ""),
      };
    });
    const padding = measured.map((run, index) => {
      const previous = measured[index - 1];
      const gap = previous ? previous.trailing + run.leading : 0;
      return gap > 0 ? Math.max(0, Math.max(previous.codeGap, run.codeGap) - gap) : 0;
    });
    const lineWidth = measured.reduce((sum, run, index) => sum + run.advance + padding[index], 0);
    const free = Math.max(0, rect.width - lineWidth);
    let x = align === "center" ? free / 2 : align === "right" ? free : 0;
    const snap = (value: number) => Math.round(value * density) / density;
    return measured.flatMap(({ run, advance, leading, value }, index) => {
      x += padding[index];
      const left = snap(x + leading);
      x += advance;
      if (!value || left >= label.width) return [];
      const key = keys.keyOf(run.style);
      return [
        {
          ...fields,
          translation: [left, snap(line.y)],
          width: label.width - left,
          text: `<${key}>${escapeMarkup(value)}</${key}>`,
          drawingStyles: { [key]: label.drawingStyles[key], default: label.drawingStyles.default },
          horizAlign: "left",
        },
      ];
    });
  });
}

/**
 * A committed label that a focus presentation can write a new text into, and
 * the inputs of that text's layout. Key time and idle prefetching both lay out
 * through `layoutPresentedLabel`, so they ask the paragraph cache the same
 * question.
 */
export interface PresentedLabel {
  readonly node: SceneTreeElement;
  /** The label is a fixed-size one: its geometry does not depend on its text. */
  readonly fixed: boolean;
  /** Convert a wrapping title's measured height to its snapped native extent. */
  readonly paintHeight?: (height: number) => number;
  readonly style: LayoutStyle;
  readonly metrics: TextMetrics;
  readonly width: number;
  readonly lines: number;
  readonly ellipsizeMode: NonNullable<SceneTreeElement["props"]["layout"]>["ellipsizeMode"];
}

/** Lay out `text` for the label. The result stays in the font's paragraph
 * cache for the commit that follows a presentation, and for the next visit. */
export function layoutPresentedLabel(label: PresentedLabel, text: string): TextLayout {
  return layoutText(
    text,
    label.style,
    label.metrics,
    label.width,
    label.lines,
    label.ellipsizeMode,
    // React's commit lays out this same text next. Keep the layout for it.
    true,
  );
}
