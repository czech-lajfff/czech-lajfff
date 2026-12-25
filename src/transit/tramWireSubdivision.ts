import type { TerrainData } from '../data/types';
import { sampleHeight } from '../world/heightfield';
import { CONTACT_HEIGHT } from './tramWireHeight';

type Point = [number, number, number];
type Wire = { a: Point; b: Point };

// Rezerva proti mezi 10 cm. Běžný vstup z TramOverhead má délku do 10 m,
// tedy pro 10m DMR nejvýše dva vnitřní řezy.
export const WIRE_TOLERANCE = 0.09;
const MAX_CUTS = 8, MAX_PARTS = 16;

function cutsAtGrid(d: TerrainData, a: Point, b: Point) {
  const cuts = [0, 1];
  function axis(start: number, end: number, origin: number, count: number) {
    if (start === end) return true;
    const first = Math.max(0, Math.floor((Math.min(start, end) - origin) / d.cell) + 1);
    const last = Math.min(count - 1, Math.ceil((Math.max(start, end) - origin) / d.cell) - 1);
    if (last - first + 1 > MAX_CUTS - (cuts.length - 2)) return false;
    for (let i = first; i <= last; i++) {
      const t = (origin + i * d.cell - start) / (end - start);
      if (t > 0 && t < 1) cuts.push(t);
    }
    return true;
  }
  if (!axis(a[0], b[0], d.x0, d.nx) || !axis(a[2], b[2], d.z0, d.nz)) return null;
  return [...new Set(cuts)].sort((u, v) => u - v);
}

/**
 * Pouze pro úsečku celou na bilineárním DMR. Volající musí vyloučit desky,
 * jejich přechody a prolnutí s jiným rastrem. null = nelze zaručit mez,
 * ponechat celý původní drát a chybu hlásit, nikoli nasadit část výsledku.
 * Vstupní konce (i jejich identita) zůstávají. Chyby v metrech před Float32.
 */
export function subdivideTerrainWire(d: TerrainData, wire: Wire) {
  const { a, b } = wire;
  if (!(d.cell > 0) || !Number.isFinite(d.cell) || d.nx < 2 || d.nz < 2
    || d.heights.length !== d.nx * d.nz) return null;
  if (!a.every(Number.isFinite) || !b.every(Number.isFinite) || (a[0] === b[0] && a[2] === b[2])) return null;
  const cuts = cutsAtGrid(d, a, b);
  if (!cuts) return null;
  const point = (t: number): Point => {
    const x = a[0] + (b[0] - a[0]) * t, z = a[2] + (b[2] - a[2]) * t;
    return [x, sampleHeight(d, x, z) + CONTACT_HEIGHT, z];
  };
  // Konce nepřepočítávat přes a + (b − a); mohlo by se ztratit pár bitů.
  const nodes = cuts.map(t => t === 0 ? a : t === 1 ? b : point(t));
  const last = cuts.length - 1;
  for (const p of [a, b]) {
    if (p[1] !== sampleHeight(d, p[0], p[2]) + CONTACT_HEIGHT) return null;
  }

  // Na každém intervalu mezi řezy je výška kvadratická. Proti vlastní
  // tětivě má chybu 4*m*u*(1-u), kde m je chyba v půli, u místní podíl.
  const bend = cuts.slice(1).map((t, i) =>
    (nodes[i][1] + nodes[i + 1][1]) / 2 - point((cuts[i] + t) / 2)[1]);
  if (!bend.every(Number.isFinite)) return null;
  const wires: Wire[] = [];
  let before = 0, after = 0;
  const divide = (lo: number, hi: number): boolean => {
    const left = nodes[lo], right = nodes[hi];
    const error = (i: number) => left[1] + (right[1] - left[1]) *
      ((cuts[i] - cuts[lo]) / (cuts[hi] - cuts[lo])) - nodes[i][1];
    let worst = 0, split = lo, edge = -1;
    for (let i = lo; i < hi; i++) {
      const p = error(i), q = error(i + 1), m = bend[i];
      worst = Math.max(worst, Math.abs(p), Math.abs(q));
      if (i > lo && Math.abs(p) > edge) {
        edge = Math.abs(p);
        split = i;
      }
      // Vrchol paraboly po přičtení lineární chyby konců.
      if (m !== 0) {
        const u = 0.5 + (q - p) / (8 * m);
        if (u > 0 && u < 1) worst = Math.max(worst, Math.abs(p + u * (q - p + 4 * m * (1 - u))));
      }
    }
    if (lo === 0 && hi === last) before = worst;
    // Řez na nejhorší vnitřní hraně. Ostatní hrany se znovu posoudí
    // vůči novým tětivám, ne každá se musí stát vrcholem.
    if (worst > WIRE_TOLERANCE && hi > lo + 1) {
      return divide(lo, split) && divide(split, hi);
    }
    // V jediné buňce klesá chyba jako 1/n².
    const n = Math.max(1, Math.ceil(Math.sqrt(worst / WIRE_TOLERANCE)));
    if (!Number.isFinite(n) || wires.length + n > MAX_PARTS) return false;
    after = Math.max(after, worst / (n * n));
    let start = left;
    for (let j = 1; j <= n; j++) {
      const end = j === n ? right : point(cuts[lo] + (cuts[hi] - cuts[lo]) * j / n);
      if (Math.hypot(end[0] - start[0], end[2] - start[2]) < 1e-5) return false;
      wires.push(start === a && end === b ? wire : { a: start, b: end });
      start = end;
    }
    return true;
  };
  return divide(0, last) ? { wires, before, after } : null;
}
