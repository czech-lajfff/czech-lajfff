// Nezávisle na tvaru obálky: projekce skutečně indexovaných horních ploch.
import { cross } from './geometry.mjs';
import { coverage } from './roof-overlap.mjs';

export function upper({ position, index, detail }) {
  const result = [];
  for (let i = 0; i < (detail?.start ?? index.length); i += 3) {
    const tri = [0, 1, 2].map(j => {
      const k = 3 * index[i + j];
      return [position[k], position[k + 1], position[k + 2]];
    });
    if (cross(tri)[1] > 0) result.push(tri);
  }
  if (!result.length) throw new Error('Chybí horní plocha.');
  return result;
}

export function projectedOverlap(a, b) {
  const { union, outside } = coverage(upper(a), coverage(upper(b)).shape);
  return Math.max(0, union - outside);
}

// Svislý paprsek v místních metrech. Vrátí pouze nejvyšší líc, nikoliv
// interpolaci podle obálky; null rozlišuje volné místo od hladiny řeky.
export function roofAt(triangles, x, z) {
  let top = null;
  for (const [a, b, c] of triangles) {
    const [nx, ny, nz] = cross([a, b, c]);
    if (ny <= 0) continue;
    const inside = (p, q) => (q[2] - p[2]) * (x - p[0]) >= (q[0] - p[0]) * (z - p[2]);
    if (!inside(a, b) || !inside(b, c) || !inside(c, a)) continue;
    const y = a[1] - ((x - a[0]) * nx + (z - a[2]) * nz) / ny;
    if (top === null || y > top) top = y;
  }
  return top;
}
