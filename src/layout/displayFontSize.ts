/** Both native Labels and bitmap fonts use integral point sizes. */
export function displayFontSize(points: number, density: number) {
  return Math.max(1, Math.min(512, Math.round(points * density)));
}
