export type RoofPoint = readonly [number, number, number];

/** Výška svislého paprsku nad trojúhelníkem v rovině XZ, nebo undefined mimo jeho půdorys. */
export function roofTriangleHeight(x: number, z: number, a: RoofPoint, b: RoofPoint, c: RoofPoint): number | undefined {
  const det = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
  if (Math.abs(det) < 1e-8) return undefined;
  const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / det;
  const v = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / det;
  const w = 1 - u - v;
  if (u < -1e-6 || v < -1e-6 || w < -1e-6) return undefined;
  return u * a[1] + v * b[1] + w * c[1];
}
