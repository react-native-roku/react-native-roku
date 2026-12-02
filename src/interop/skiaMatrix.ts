/** A row-major matrix using Skia's column-vector coordinate convention. */
export type Matrix4 = readonly [
  m00: number,
  m01: number,
  m02: number,
  m03: number,
  m10: number,
  m11: number,
  m12: number,
  m13: number,
  m20: number,
  m21: number,
  m22: number,
  m23: number,
  m30: number,
  m31: number,
  m32: number,
  m33: number,
];

export function Matrix4(): Matrix4 {
  return translate(0, 0);
}

export function translate(x: number, y: number, z = 0): Matrix4 {
  return [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z, 0, 0, 0, 1];
}

export function scale(x: number, y: number, z = 1, pivot?: { x: number; y: number }): Matrix4 {
  const shiftX = pivot ? pivot.x * (1 - x) : 0;
  const shiftY = pivot ? pivot.y * (1 - y) : 0;
  return [x, 0, 0, shiftX, 0, y, 0, shiftY, 0, 0, z, 0, 0, 0, 0, 1];
}

export function multiply4(left: Matrix4, right: Matrix4): Matrix4 {
  const product: number[] = [];
  for (let row = 0; row < 4; row++) {
    for (let column = 0; column < 4; column++) {
      let value = 0;
      for (let axis = 0; axis < 4; axis++)
        value += left[row * 4 + axis]! * right[axis * 4 + column]!;
      product.push(value);
    }
  }
  return product as unknown as Matrix4;
}
