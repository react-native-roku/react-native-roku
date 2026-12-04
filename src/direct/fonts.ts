import { warnOnce } from "../host/degrade";
import type { LayoutStyle } from "../layout/flexLayout";
import type { TextMetricProvider } from "../layout/textLayout";
import type { SceneNodeRef } from "../scene/sceneGraph.types";

/** Native font readiness never holds a React commit. Layout can use ready
 * metrics immediately and otherwise measures the plain Label at its design size. */
export interface DirectFonts extends TextMetricProvider {
  labelFont(style: LayoutStyle): SceneNodeRef | string | undefined;
}
export function synchronousFonts(source: TextMetricProvider): DirectFonts {
  function pending(error: unknown, style: LayoutStyle) {
    // Canvas and the app can come from distinct bundles, with separate Error constructors.
    if (
      typeof error !== "object" ||
      error === null ||
      !("code" in error) ||
      error.code !== "C04_FONT_PENDING"
    )
      throw error;
    warnOnce(
      "direct-font-estimate",
      "C04_FONT_ESTIMATE",
      "Using estimated text advances until packaged font metrics are available.",
    );
    return Number(style.fontSize ?? 14);
  }
  return {
    prepare() {},
    metrics(style) {
      try {
        return source.metrics(style);
      } catch (error) {
        const size = pending(error, style);
        return {
          lineHeight: size * 1.25,
          width(text) {
            let units = 0;
            for (const glyph of text)
              units += glyph === " " ? 0.35 : glyph.codePointAt(0)! >= 0x2e80 ? 1 : 0.62;
            return units * size;
          },
        };
      }
    },
    labelFont(style) {
      try {
        return source.nativeLabelFont?.(style) ?? source.font?.(style);
      } catch (error) {
        pending(error, style);
        return undefined;
      }
    },
  };
}
