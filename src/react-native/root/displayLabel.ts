import { warnOnce } from "../../host/degrade";
import type { Affine } from "../../layout/affine";
import type { LayoutStyle } from "../../layout/flexLayout";
import type { PaintFont, TextMetricProvider } from "../../layout/textLayout";
import type { SceneTreeElement } from "../../renderer/SceneRoot";
import type { SceneValue } from "../../scene/sceneGraph.types";

const hdMinimumFontSize = 16;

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
  viewportHeight: number,
  isCurrent: () => boolean,
): void | Promise<void> {
  const outputScale = text.displayScale;
  const paintFont = text.paintFont;
  if (
    !outputScale ||
    !paintFont ||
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
  const logicalSize = Number(style.fontSize ?? 14);
  const fontSize = Math.round(logicalSize * density);
  if (!Number.isInteger(fontSize) || fontSize < 1 || fontSize > 512) return;
  const value = fields.text;
  const width = Math.ceil(Number(fields.width) * density);
  const height = Math.ceil(Number(fields.height) * density);
  // A large TV canvas can leave its single-line secondary text too small
  // on an HD output. Keep the preferred size inside the existing line box.
  const preferredSize =
    viewportHeight * outputScale === 720 && density > 1 && height >= hdMinimumFontSize
      ? Math.max(hdMinimumFontSize, fontSize)
      : fontSize;
  const paintAt = (size: number): void | Promise<void> => {
    if (!isCurrent()) return;
    const naturalSize = () => (size > fontSize ? paintAt(fontSize) : undefined);
    const paint = ({ font, metrics }: PaintFont) => {
      if (!isCurrent()) return;
      const advance = metrics.width(value);
      if (advance > width) {
        // Glyph hinting can make an exact-fit line wider at the display size.
        // Try a native point size that fits the same words and clip. Measure
        // it again before committing; keep the authored face if it also fails.
        if (size === fontSize && density > 1) {
          const fitted = Math.floor((size * width) / advance);
          if (fitted > logicalSize && fitted < size) return paintAt(fitted);
        }
        return naturalSize();
      }
      if (fields.displayPartialLines !== true && metrics.lineHeight > height) return naturalSize();
      fields.font = font;
      fields.width = width;
      fields.height = height;
      fields.scale = [reciprocal, reciprocal];
      fields.translation = translation;
      if (Array.isArray(fields.clippingRect))
        fields.clippingRect = fields.clippingRect.map((value) => Number(value) * density);
    };
    const failed = () => {
      if (!isCurrent()) return;
      warnOnce(
        "text-display-font",
        "C04_DISPLAY_FONT",
        "A display-size font could not be prepared. Text uses the closest available size.",
      );
      return naturalSize();
    };
    try {
      const pending = paintFont.call(text, { ...style, fontSize: size });
      if ("then" in pending) return Promise.resolve(pending).then(paint).catch(failed);
      return paint(pending);
    } catch {
      return failed();
    }
  };
  return paintAt(preferredSize);
}
