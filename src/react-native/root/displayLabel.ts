import { warnOnce } from "../../host/degrade";
import type { Affine } from "../../layout/affine";
import type { LayoutStyle } from "../../layout/flexLayout";
import type { PaintFont, TextMetricProvider } from "../../layout/textLayout";
import type { SceneTreeElement } from "../../renderer/SceneRoot";
import type { SceneValue } from "../../scene/sceneGraph.types";

export function canPaintDisplayLabel(text: TextMetricProvider, entry: SceneTreeElement): boolean {
  return (
    text.displayScale !== undefined &&
    entry.type === "label" &&
    entry.props.layout?.numberOfLines === 1
  );
}

/** Change only paint fields. Yoga, accessibility, and measure() keep the
 * authored font and the semantic world transform. */
export function prepareDisplayLabel(
  text: TextMetricProvider,
  style: LayoutStyle,
  world: Affine,
  fields: Record<string, SceneValue>,
  isCurrent: () => boolean,
): void | Promise<void> {
  const outputScale = text.displayScale;
  if (
    !outputScale ||
    !text.paintFont ||
    !fields.font ||
    !fields.visible ||
    fields.numLines !== 1 ||
    typeof fields.text !== "string" ||
    !fields.text ||
    fields.scale ||
    world[1] !== 0 ||
    world[2] !== 0 ||
    world[0] !== world[3]
  )
    return;
  const density = world[0] * outputScale;
  if (density <= 0) return;
  const [x, y] = fields.translation as readonly number[];
  const px = world[4] * outputScale;
  const py = world[5] * outputScale;
  const reciprocal = 1 / density;
  const translation = [
    x + (Math.round(px) - px) * reciprocal,
    y + (Math.round(py) - py) * reciprocal,
  ];
  if (density === 1) {
    fields.translation = translation;
    return;
  }
  const fontSize = Math.round(Number(style.fontSize ?? 14) * density);
  if (!Number.isInteger(fontSize) || fontSize < 1 || fontSize > 512) return;
  const value = fields.text;
  const width = Math.ceil(Number(fields.width) * density);
  const height = Math.ceil(Number(fields.height) * density);
  const paint = ({ font, metrics }: PaintFont) => {
    if (!isCurrent()) return;
    // Hinting can change the advance at a different pixel size. Keep the
    // original paint if that change would introduce a second ellipsis or clip.
    if (
      metrics.width(value) > width ||
      (fields.displayPartialLines !== true && metrics.lineHeight > height)
    )
      return;
    fields.font = font;
    fields.width = width;
    fields.height = height;
    fields.scale = [reciprocal, reciprocal];
    fields.translation = translation;
    if (Array.isArray(fields.clippingRect))
      fields.clippingRect = fields.clippingRect.map((value) => Number(value) * density);
  };
  const fallback = () => {
    if (isCurrent())
      warnOnce(
        "text-display-font",
        "C04_DISPLAY_FONT",
        "A display-size font could not be prepared. Text uses the ordinary Label rendering.",
      );
  };
  try {
    const pending = text.paintFont({ ...style, fontSize });
    if ("then" in pending) return Promise.resolve(pending).then(paint).catch(fallback);
    paint(pending);
  } catch {
    fallback();
  }
}
