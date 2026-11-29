/** Start and end points for a CSS-style angle through `center`. */
export function angleToPoints(
  angle: number,
  center: { readonly x: number; readonly y: number } = { x: 0.5, y: 0.5 },
) {
  const radians = (angle * Math.PI) / 180,
    dx = Math.sin(radians) / 2,
    dy = -Math.cos(radians) / 2;
  const round = (value: number) => Math.round(value * 1e6) / 1e6;
  return {
    start: { x: round(center.x - dx), y: round(center.y - dy) },
    end: { x: round(center.x + dx), y: round(center.y + dy) },
  };
}
