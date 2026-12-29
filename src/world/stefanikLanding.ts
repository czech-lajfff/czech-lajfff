import { pointInRing, Polyline } from '../core/util';
import type { Point } from '../roads/platformProfile';

// ZPS Praha 7, 30. 11. 2026. Horní hrany 1000312945060, 1000313833347,
// 1000313833349, 1000314988975 a 1000382174000. Osa DI 1000414312248 má 196,57 m Bpv.
export const stefanikLanding: Point[] = [
  [402.67, -857.76], [407.10, -858.43], [407.73, -858.52], [408.32, -858.79],
  [408.80, -859.30], [409.15, -859.99], [409.28, -860.97], [409.00, -860.98],
  [407.21, -860.66], [407.17, -860.52], [407.07, -860.41], [406.94, -860.35],
  [406.78, -860.34], [406.63, -860.41], [406.53, -860.57], [402.39, -859.84],
];

const outline = stefanikLanding.flat();
const edge = new Polyline([...outline, ...stefanikLanding[0]]);

export function inStefanikLanding(x: number, z: number): boolean {
  return x >= 402.38 && x <= 409.29 && z >= -860.99 && z <= -857.75
    && (pointInRing(x, z, outline) || edge.project(x, z).d <= 0.00005);
}
