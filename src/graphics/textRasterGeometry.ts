import { degraded } from "../host/degrade";
import { RokuHostError } from "../scene/sceneGraph.types";
import { rokuColor } from "../react-native/styleSheet";
import {
  maximumRasterEdge,
  textureScale,
  warnTextureReduction,
  type TextureBounds,
} from "./textureBounds";
import { displayFontSize } from "../layout/displayFontSize";
import type { TextRasterRequest, TextRasterSpec, TextDrawCommand } from "./textRaster.types";
/** Preserve an em on either side for glyph overhang beyond the measured advance.
 * The blur's own inset is added by the bitmap builder. Keep alignment in the
 * original Yoga box even when the bitmap no longer fills it. */
export function textRasterFrame(width: number, advance: number, size: number, align: unknown) {
  const extent = Math.min(width, Math.ceil(Math.max(0, advance) + 2 * size));
  const spare = width - extent;
  return { width: extent, offsetX: align === "right" ? spare : align === "center" ? spare / 2 : 0 };
}

export function textRasterSpec(
  request: TextRasterRequest,
  compact = false,
  bounds?: TextureBounds,
): TextRasterSpec {
  const { style, layout, metrics } = request,
    spacing = Number(style.letterSpacing ?? 0),
    size = Number(style.fontSize ?? 14);
  const shadow = style.textShadowOffset as { width?: number; height?: number } | undefined;
  const requestedRadius = Number(style.textShadowRadius ?? 0),
    sx = Number(shadow?.width ?? 0),
    sy = Number(shadow?.height ?? 0);
  if (
    ![spacing, size, requestedRadius, sx, sy, request.width, request.height].every(
      Number.isFinite,
    ) ||
    size <= 0 ||
    requestedRadius < 0 ||
    request.width < 0 ||
    request.height < 0
  )
    throw new RokuHostError(
      "C04_RASTER_GEOMETRY",
      "Text raster geometry must be finite and nonnegative",
    );
  if (requestedRadius > 32)
    degraded(
      "C04_TEXT_SHADOW",
      `textShadowRadius ${requestedRadius} is above the 32px the text raster can blur; it is drawn with 32.`,
    );
  const radius = Math.min(32, requestedRadius);
  const display = request.display;
  const padding = radius * 1.5 + Math.max(Math.abs(sx), Math.abs(sy)) + 2;
  const inset = display ? Math.ceil(padding * display.scale) / display.scale : Math.ceil(padding);
  // Negative tracking can reverse advances and draw outside the measured line.
  const frame =
    compact && spacing >= 0
      ? textRasterFrame(request.width, layout.width, size, style.textAlign)
      : { width: request.width, offsetX: 0 };
  const logicalWidth = Math.max(1, Math.ceil(frame.width) + inset * 2),
    logicalHeight = Math.max(1, Math.ceil(request.height) + inset * 2);
  const rasterBounds = {
    width: Math.min(bounds?.width ?? maximumRasterEdge, display?.width ?? maximumRasterEdge),
    height: Math.min(bounds?.height ?? maximumRasterEdge, display?.height ?? maximumRasterEdge),
  };
  const maximumScale = textureScale(logicalWidth, logicalHeight, rasterBounds);
  const portableScale = textureScale(logicalWidth, logicalHeight);
  if ((bounds || display) && maximumScale < Math.min(display?.scale ?? 2, portableScale))
    warnTextureReduction(rasterBounds);
  else if (portableScale < 1)
    degraded(
      "C04_RASTER_SIZE",
      `A text raster of ${logicalWidth}x${logicalHeight} px is over the native 2048px bitmap limit; it is drawn from a smaller bitmap, so it is softer.`,
    );
  const displayScale = display && Math.min(display.scale, maximumScale);
  const fontSize = displayScale
    ? displayFontSize(size, displayScale)
    : Math.max(
        1,
        Math.min(
          512,
          Math.floor(size * maximumScale),
          Math.round(size * Math.min(2, maximumScale)),
        ),
      );
  // The native bitmap font is integral. A fractional bitmap scale preserves
  // the exact authored logical font size without rounding the product style.
  const scale = displayScale ?? fontSize / size;
  if (scale > maximumScale)
    throw new RokuHostError(
      "C04_RASTER_FONT_SIZE",
      "The native font cannot fit this bitmap budget",
    );
  const lineHeight = Number(style.lineHeight ?? metrics.lineHeight),
    commands: TextDrawCommand[] = [];
  for (const [index, line] of layout.lines.entries()) {
    const width = metrics.width(line) + Math.max(0, Array.from(line).length - 1) * spacing;
    const align = style.textAlign ?? "left";
    if (!["left", "auto", "center", "right"].includes(String(align)))
      degraded(
        "C04_TEXT_ALIGN",
        `textAlign ${String(align)} needs a shaping adapter Roku lacks; the text is aligned left.`,
      );
    const x =
        inset +
        (align === "center"
          ? (frame.width - width) / 2
          : align === "right"
            ? frame.width - width
            : 0),
      y = inset + index * lineHeight;
    // Tracked runs admit Latin and punctuation and independent rating stars. A
    // line with any other character (an emoji, CJK, Arabic) must not become
    // isolated codepoints, which would break its grapheme and script shaping,
    // and real titles contain such text. It is drawn whole, as an untracked
    // line is, keeping the measured width and position the tracked layout gave
    // it; its letters lose the tracking, not the screen.
    const trackable = Array.from(line).every((char) => {
      const point = char.codePointAt(0)!;
      return (
        point <= 0x024f ||
        (point >= 0x2000 && point <= 0x206f) ||
        point === 0x2605 ||
        point === 0x2606
      );
    });
    // Tracking so negative that a glyph would move backwards is drawn whole too.
    const reversed =
      spacing < 0 && Array.from(line).some((char) => metrics.width(char) + spacing < 0);
    if (reversed)
      degraded(
        "C04_LETTER_SPACING",
        `letterSpacing ${spacing} would move glyphs backwards; the line is drawn whole, without spacing.`,
        "C04_LETTER_SPACING:reverse",
      );
    if (!spacing || !trackable || reversed) {
      // A whole line keeps native shaping and spacing. Hinted advances do not
      // scale exactly (Inter runs about 5% wider at twice the measured size),
      // so the line carries its measured width and the native raster draws the
      // run smaller if a line would overflow it.
      commands.push({ text: line, x: x * scale, y: y * scale, width: width * scale });
      continue;
    }
    const points = Array.from(line);
    points.forEach((char, position) =>
      commands.push({
        text: char,
        x:
          (x +
            metrics.width(points.slice(0, position + 1).join("")) -
            metrics.width(char) +
            position * spacing) *
          scale,
        y: y * scale,
      }),
    );
  }
  return {
    width: Math.min(rasterBounds.width, Math.ceil(logicalWidth * scale)),
    ...(frame.offsetX && {
      offsetX: display ? Math.round(frame.offsetX * display.scale) / display.scale : frame.offsetX,
    }),
    height: Math.min(rasterBounds.height, Math.ceil(logicalHeight * scale)),
    inset,
    scale,
    fontFamily: String(style.fontFamily ?? "RokuDefault"),
    fontSize,
    layoutSize: display ? displayFontSize(size, display.scale) : Math.trunc(size),
    layoutLineHeight: display ? metrics.lineHeight * display.scale : metrics.lineHeight,
    commands,
    color: rokuColor(style.color ?? "white"),
    shadowColor: rokuColor(style.textShadowColor ?? "transparent"),
    shadowX: sx * scale,
    shadowY: sy * scale,
    shadowRadius: radius * scale,
  };
}
