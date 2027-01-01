import { displayFontSize } from "../../layout/displayFontSize";
import type { LayoutStyle } from "../../layout/flexLayout";
import type { TextMetricProvider, TextMetrics } from "../../layout/textLayout";
import type { SceneFields, SceneValue } from "../../scene/sceneGraph.types";

/** Give layout the device font's metrics expressed in the view's local units.
 * The same resource is attached to the label, whose paint scale is reciprocal. */
export function displayText(text: TextMetricProvider, density: number) {
  const fontSize = (style: LayoutStyle) => displayFontSize(Number(style.fontSize ?? 14), density);
  const deviceStyle = (style: LayoutStyle) => ({ ...style, fontSize: fontSize(style) });
  // One prepared font serves every text of its size, so it is wrapped once.
  const wrapped = new WeakMap<TextMetrics, TextMetrics>();
  return {
    density,
    displayScale: density,
    fontSize,
    prepare: (style) => text.prepare(deviceStyle(style)),
    font: text.font && ((style) => text.font!(deviceStyle(style))),
    nativeLabelFont: text.nativeLabelFont && ((style) => text.nativeLabelFont!(deviceStyle(style))),
    fontFamily: text.fontFamily?.bind(text),
    fontAsset: text.fontAsset?.bind(text),
    hasFont: text.hasFont?.bind(text),
    metrics(style) {
      const metrics = text.metrics(deviceStyle(style));
      let local = wrapped.get(metrics);
      if (!local) {
        local = {
          lineHeight: metrics.lineHeight / density,
          width: (value) => metrics.width(value) / density,
          ...(metrics.labelWidth && {
            labelWidth: (value: string) => metrics.labelWidth!(value) / density,
          }),
        };
        wrapped.set(metrics, local);
      }
      return local;
    },
  } satisfies TextMetricProvider & { density: number; fontSize(style: LayoutStyle): number };
}

export type DisplayText = ReturnType<typeof displayText>;

/** Express a logical label box in the coordinate units of its device font.
 * Preserve authored transforms, including their pivot, and scale the clip too. */
export function scaleTextPaint(fields: Record<string, SceneValue>, density: number): SceneFields {
  if (density === 1) return fields;
  const scale = (fields.scale as number[] | undefined) ?? [1, 1];
  fields.scale = [scale[0] / density, scale[1] / density];
  for (const name of ["width", "height", "lineSpacing"] as const)
    if (typeof fields[name] === "number") fields[name] *= density;
  if (Array.isArray(fields.clippingRect))
    fields.clippingRect = (fields.clippingRect as number[]).map((value) => value * density);
  if (Array.isArray(fields.scaleRotateCenter)) {
    const [x, y] = fields.scaleRotateCenter as number[];
    const [left, top] = fields.translation as number[];
    fields.scaleRotateCenter = [x * density, y * density];
    fields.translation = [left + x * (1 - density), top + y * (1 - density)];
  }
  return fields;
}
