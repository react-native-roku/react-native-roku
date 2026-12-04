import { RokuHostError } from "../scene/sceneGraph.types";
/** Separable Gaussian convolution of the complete text mask, preserving overlap. */
export function gaussianAlpha(
  source: Uint8Array,
  width: number,
  height: number,
  radius: number,
): Float32Array {
  if (
    source.length !== width * height ||
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width < 1 ||
    height < 1 ||
    !Number.isFinite(radius) ||
    radius < 0 ||
    radius > 64
  )
    throw new RokuHostError("C04_RASTER_PIXELS", "Invalid alpha raster or blur radius");
  if (!radius) return Float32Array.from(source, (value) => value / 255);
  const sigma = radius / 2,
    reach = Math.ceil(sigma * 3),
    kernel = Array.from({ length: reach * 2 + 1 }, (_, index) =>
      Math.exp(-((index - reach) ** 2) / (2 * sigma * sigma)),
    ),
    sum = kernel.reduce((a, b) => a + b, 0);
  const horizontal = new Float32Array(source.length),
    result = new Float32Array(source.length);
  let left = width,
    right = -1,
    top = height,
    bottom = -1;
  // Layout can give a short label the full column. Only ink and its kernel
  // support contribute to either pass.
  for (let y = 0; y < height; y++) {
    const row = y * width;
    let first = 0;
    while (first < width && source[row + first] === 0) first++;
    if (first === width) continue;
    let last = width - 1;
    while (source[row + last] === 0) last--;
    const start = Math.max(0, first - reach),
      end = Math.min(width - 1, last + reach);
    left = Math.min(left, start);
    right = Math.max(right, end);
    top = Math.min(top, y);
    bottom = y;
    for (let x = start; x <= end; x++) {
      let value = 0;
      const from = Math.max(-reach, first - x),
        to = Math.min(reach, last - x);
      for (let k = from; k <= to; k++) value += source[row + x + k] * kernel[k + reach];
      horizontal[row + x] = value / (sum * 255);
    }
  }
  for (let y = Math.max(0, top - reach); y <= Math.min(height - 1, bottom + reach); y++) {
    const from = Math.max(-reach, top - y),
      to = Math.min(reach, bottom - y);
    for (let x = left; x <= right; x++) {
      let value = 0;
      for (let k = from; k <= to; k++) value += horizontal[(y + k) * width + x] * kernel[k + reach];
      result[y * width + x] = value / sum;
    }
  }
  return result;
}
const rgba = (color: string) => {
  const value = Number(color);
  return [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, (value & 255) / 255];
};
/** Source-over composition in straight RGBA, with subpixel shadow translation. */
export function paintTextMask(
  mask: Uint8Array,
  width: number,
  height: number,
  color: string,
  shadowColor: string,
  radius: number,
  offsetX: number,
  offsetY: number,
): Uint8Array {
  const painted = mask.length === width * height * 4 ? mask : undefined;
  if (painted) {
    mask = new Uint8Array(width * height);
    for (let pixel = 0; pixel < mask.length; pixel++) mask[pixel] = painted[pixel * 4 + 3];
  }
  const ink = rgba(color),
    shadow = rgba(shadowColor),
    blurred = gaussianAlpha(mask, width, height, shadow[3] ? radius : 0),
    result = new Uint8Array(mask.length * 4);
  const integralOffset = Number.isInteger(offsetX) && Number.isInteger(offsetY);
  const sample = (x: number, y: number) =>
    x < 0 || y < 0 || x >= width || y >= height ? 0 : blurred[y * width + x];
  for (let y = 0; y < height; y++) {
    const row = y * width,
      py = y - offsetY;
    for (let x = 0; x < width; x++) {
      const px = x - offsetX;
      let back = 0;
      if (shadow[3]) {
        if (integralOffset) {
          back = sample(px, py) * shadow[3];
        } else {
          const ix = Math.floor(px),
            iy = Math.floor(py),
            fx = px - ix,
            fy = py - iy;
          back =
            ((sample(ix, iy) * (1 - fx) + sample(ix + 1, iy) * fx) * (1 - fy) +
              (sample(ix, iy + 1) * (1 - fx) + sample(ix + 1, iy + 1) * fx) * fy) *
            shadow[3];
        }
      }
      const front = (mask[row + x] / 255) * ink[3],
        alpha = front + back * (1 - front),
        index = (row + x) * 4;
      if (!alpha) continue;
      for (let channel = 0; channel < 3; channel++)
        result[index + channel] = Math.round(
          ((painted ? painted[index + channel] : ink[channel]) * front +
            shadow[channel] * back * (1 - front)) /
            alpha,
        );
      result[index + 3] = Math.round(alpha * 255);
    }
  }
  return result;
}
