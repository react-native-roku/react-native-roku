const designWidth = 1920;
const designHeight = 1080;

interface Size {
  readonly width: number;
  readonly height: number;
}

function readSize(value: unknown): Size | undefined {
  if (!value || typeof value !== "object") return;
  const { width, height } = value as Size;
  if (Number.isSafeInteger(width) && width > 0 && Number.isSafeInteger(height) && height > 0)
    return { width, height };
}

/** Density and texture budget of the UI surface, in physical pixels. */
export interface UiResolution extends Size {
  readonly scale: number;
  readonly pixelScale: readonly [number, number];
  /** Origin of the contained logical canvas on the UI surface. */
  readonly offset: readonly [number, number];
}

export function resolveUiResolution(designValue: unknown, uiValue: unknown) {
  const ui = readSize(uiValue);
  // The generated manifest offers both square-pixel modes. If an older
  // firmware only reports its HD/FHD UI, its matching design is selected.
  const design =
    readSize(designValue) ??
    (ui && (ui.height === 720 || ui.height === 1080) && ui.width * 9 === ui.height * 16
      ? ui
      : undefined);
  if (!design) return;

  const scale = Math.min(design.width / designWidth, design.height / designHeight);
  const offset = [
    (design.width - designWidth * scale) / 2,
    (design.height - designHeight * scale) / 2,
  ] as const;
  const physical = ui ?? design;
  const outputX = physical.width / design.width;
  const outputY = physical.height / design.height;
  // Roku can stretch a design to a non-square-pixel SD output. Leave that
  // firmware mapping intact and measure the limiting screen axis.
  const resolution: UiResolution = {
    ...physical,
    scale: scale * Math.min(outputX, outputY),
    pixelScale: [scale * outputX, scale * outputY],
    offset: [offset[0] * outputX, offset[1] * outputY],
  };
  return { design, resolution, scale, offset };
}
