// Podle #706 b3f4f659. Nezávisle na tvaru obálky: projekce skutečně indexovaných horních ploch.
import polygon from 'polygon-clipping';
import { asPolygon, cross, multiArea, ringArea } from './geometry.mjs';
import { coverage } from './roof-overlap.mjs';

export function upper({ position, index, detail }) {
  const result = [];
  const end = detail?.start ?? index.length;
  if (!Number.isInteger(end) || end < 0 || end % 3 || end > index.length) throw new Error('Neplatný rozsah indexu.');
  for (let i = 0; i < end; i += 3) {
    const tri = [0, 1, 2].map(j => {
      const k = 3 * index[i + j];
      return [position[k], position[k + 1], position[k + 2]];
    });
    if (tri.some(p => !p.every(Number.isFinite))) throw new Error('Neplatný vrchol nebo index.');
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

// Jednorázový pokus na jednoduchých vnějších prstencích ověřených partyEdges.
// Uznáme jen jedinou celou protisměrnou hranu (nikoli blízkost přímek).
// Vracíme kopii *vlastní* hrubé kontury s oběma kotvami, ne návrh pro souseda.
// Při jiném pořadí, vinutí nebo dalším vynechaném bodu uvnitř tětivy nic.
export function pinSharedEdge(full, coarse, neighbour) {
  const keys = r => r.map(p => p.join(','));
  for (const ring of [full, coarse, neighbour]) {
    if (ring.length < 3 || new Set(keys(ring)).size !== ring.length ||
        ring.some(p => p.length !== 2 || !p.every(Number.isFinite)) || ringArea(ring) <= 0) return null;
  }
  const a = keys(full), b = keys(neighbour);
  const shared = [];
  for (const [i, key] of a.entries()) {
    const j = b.indexOf(key);
    if (j >= 0 && b[(j + b.length - 1) % b.length] === a[(i + 1) % a.length]) shared.push(i);
  }
  if (shared.length !== 1) return null;
  const [edge] = shared, end = (edge + 1) % a.length;
  const indices = keys(coarse).map(k => a.indexOf(k));
  if (indices.some(i => i < 0) || indices.includes(edge) || indices.includes(end)) return null;
  const before = indices.indexOf((edge + a.length - 1) % a.length);
  if (before < 0 || indices[(before + 1) % indices.length] !== (end + 1) % a.length) return null;
  if (indices.filter((i, j) => i > indices[(j + 1) % indices.length]).length !== 1) return null;
  const pinned = indices.slice();
  pinned.splice(before + 1, 0, edge, end);
  return { edge, indices, pinned, ring: pinned.map(i => [...full[i]]) };
}

// Rozděl změnu obou průmětů na skutečně přidanou a ztracenou část.
// Řezy přes trojúhelníky (projectedOverlap) jsou nezávislou kontrolou.
export function partition(before, after, neighbour) {
  const clip = ring => polygon.intersection(asPolygon(ring), asPolygon(neighbour));
  const a = clip(before), b = clip(after);
  const pieces = shape => shape.map(p => ({ area: multiArea([p]), rings: p }));
  return {
    before: multiArea(a), after: multiArea(b),
    kept: multiArea(polygon.intersection(a, b)),
    gain: pieces(polygon.difference(b, a)), loss: pieces(polygon.difference(a, b)),
  };
}

// Podepsaná vzdálenost bodu od přímky CCW obrysu, kladná dovnitř.
export function margin([x, z], [u, v], [px, pz]) {
  const dx = u - x, dz = v - z;
  return (dx * (pz - z) - dz * (px - x)) / Math.hypot(dx, dz);
}
