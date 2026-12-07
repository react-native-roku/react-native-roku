// Original monochrome outline, in thousandths of an em. A final false marks a
// quadratic control point. The second contour cuts the opening in the bulb.
const contours = [
  [
    [350, 180],
    [350, 249, false],
    [287, 317],
    [210, 394, false],
    [210, 491],
    [210, 626, false],
    [356, 710, false],
    [500, 710],
    [644, 710, false],
    [790, 626, false],
    [790, 491],
    [790, 394, false],
    [713, 317],
    [650, 249, false],
    [650, 180],
  ],
  [
    [420, 251],
    [580, 251],
    [599, 307, false],
    [659, 368],
    [718, 425, false],
    [718, 491],
    [718, 586, false],
    [610, 640, false],
    [500, 640],
    [390, 640, false],
    [282, 586, false],
    [282, 491],
    [282, 425, false],
    [341, 368],
    [401, 307, false],
  ],
  [
    [360, 140],
    [640, 140],
    [640, 83],
    [360, 83],
  ],
  [
    [405, 48],
    [595, 48],
    [557, 0],
    [443, 0],
  ],
  [
    [465, 875],
    [535, 875],
    [535, 771],
    [465, 771],
  ],
  [
    [120, 725],
    [169, 773],
    [253, 690],
    [204, 642],
  ],
  [
    [831, 773],
    [880, 725],
    [796, 642],
    [747, 690],
  ],
  [
    [58, 520],
    [160, 520],
    [160, 454],
    [58, 454],
  ],
  [
    [840, 520],
    [942, 520],
    [942, 454],
    [840, 454],
  ],
];

/** A TrueType simple glyph with no grid-fitting instructions. */
export function lightbulbGlyph(units) {
  const scale = (value) => Math.round((value * units) / 1000);
  const points = contours.flat();
  const bounds = [58, 0, 942, 875].map(scale);
  const pointsStart = 12 + contours.length * 2;
  const byteLength = pointsStart + 5 * points.length;
  const bytes = Buffer.alloc(byteLength + (byteLength % 2));
  bytes.writeInt16BE(contours.length);
  bounds.forEach((value, index) => bytes.writeInt16BE(value, 2 + 2 * index));
  let end = -1;
  contours.forEach((contour, index) => {
    end += contour.length;
    bytes.writeUInt16BE(end, 10 + 2 * index);
  });
  let x = 0,
    y = 0;
  points.forEach(([pointX, pointY, onCurve = true], index) => {
    const nextX = scale(pointX),
      nextY = scale(pointY);
    bytes[pointsStart + index] = Number(onCurve);
    bytes.writeInt16BE(nextX - x, pointsStart + points.length + 2 * index);
    bytes.writeInt16BE(nextY - y, pointsStart + 3 * points.length + 2 * index);
    x = nextX;
    y = nextY;
  });
  return { bytes, bounds, points: points.length, contours: contours.length };
}
