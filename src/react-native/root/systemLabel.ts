import { warnOnce } from "../../host/degrade";
import type { SystemLabelMetrics } from "../../layout/textLayout";
import type { SceneValue } from "../../scene/sceneGraph.types";
import { scaleTextPaint } from "./displayText";

export interface SystemLabelPaint {
  fields: Record<string, SceneValue>;
  font: string;
  text: string;
  lineHeight: number;
}

/** A named SceneGraph font has a fixed size. Fit its actual glyphs into the
 * measured line boxes while keeping the node's position, clip and alignment. */
export async function fitSystemLabels(labels: SystemLabelPaint[], measure: SystemLabelMetrics) {
  try {
    const sizes = await measure(labels.map(({ font, text }) => ({ font, text })));
    labels.forEach(({ fields, text, lineHeight }, i) => {
      const size = sizes[i];
      if (!size || !(size.height > 0 && size.width >= 0)) return;
      const lines = text.split("\n").length;
      const advance = Math.min(
        Number(fields.height) / lines,
        lineHeight + Number(fields.lineSpacing ?? 0),
      );
      const scale = Math.min(
        lineHeight / size.height,
        advance / size.height,
        size.width > 0 ? Number(fields.width) / size.width : Infinity,
      );
      if (!(Number.isFinite(scale) && scale > 0)) return;
      scaleTextPaint(fields, 1 / scale);
      fields.lineSpacing = advance / scale - size.height;
    });
  } catch {
    warnOnce(
      "system-font-measure",
      "C04_SYSTEM_FONT_MEASURE",
      "The Roku system font could not be measured. Text uses its estimated bounds.",
    );
  }
}
