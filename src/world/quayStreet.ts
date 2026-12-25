// Kde za nábřežní zdí končí koruna a začíná ulice. Koruna má pevnou šířku, vozovka a koleje ale vedou ke zdi pokaždé
// jinak blízko; bez toho by dlažba překryla jízdní pruh nebo se zařízla do kolejí.
import type { TileData } from '../data/types';
import type { Vertex } from './promenades';

/** kudy se jezdí: úsečky [ax, az, bx, bz, polovina šířky] */
export type StreetLines = Float32Array;

const WALKED = new Set(['footway', 'path', 'steps', 'cycleway', 'pedestrian', 'corridor', 'bridleway', 'platform']);
/** polovina pásu jedné koleje (m) */
const TRACK = 1.4;
/** nejdál, kam koruna k ulici sahá, a nejmenší šířka za lícem, aby se vešlo zábradlí (m) */
const REACH = 11, LEAST = 0.6;
/** nejširší vozovka ještě dosáhne ke koruně z této vzdálenosti od líce (m) */
const NEAR = 30;

export function streetLines({ roads = [], rails = [] }: Partial<Pick<TileData, 'roads' | 'rails'>>): StreetLines {
  const out: number[] = [];
  const add = (p: ArrayLike<number>, half: number) => { for (let i = 0; i + 3 < p.length; i += 2) out.push(p[i], p[i + 1], p[i + 2], p[i + 3], half); };
  for (const r of roads) if (!r.bridge && !r.tunnel && !WALKED.has(r.t)) add(r.p, r.w / 2);
  for (const r of rails) if (!r.bridge && !r.tunnel && (r.t === 'tram' || r.t === 'rail')) add(r.p, TRACK);
  return Float32Array.from(out);
}

/** Jen úsečky, které mohou zasáhnout korunu mezi `a` a `b`; `front` = vzdálenost líce od břehu (šířka náplavky). */
export function linesNear(lines: Iterable<StreetLines>, a: Vertex, b: Vertex, front = 0): number[] {
  // normála je v ohybu delší než metr
  const reach = NEAR + front * 1.25, x0 = Math.min(a.x, b.x) - reach, x1 = Math.max(a.x, b.x) + reach, z0 = Math.min(a.z, b.z) - reach, z1 = Math.max(a.z, b.z) + reach, out: number[] = [];
  for (const l of lines) for (let i = 0; i < l.length; i += 5) {
    if (Math.max(l[i], l[i + 2]) < x0 || Math.min(l[i], l[i + 2]) > x1 || Math.max(l[i + 1], l[i + 3]) < z0 || Math.min(l[i + 1], l[i + 3]) > z1) continue;
    out.push(l[i], l[i + 1], l[i + 2], l[i + 3], l[i + 4]);
  }
  return out;
}

/** Vzdálenost okraje nejbližší vozovky nebo koleje od břehu (podél normály); co vede před lícem nebo ke zdi kolmo, se nepočítá. */
export function streetEdge(v: Vertex, front: number, lines: ArrayLike<number>, reach = front + REACH + 4): number {
  let edge = Infinity;
  for (let i = 0; i < lines.length; i += 5) {
    const ax = lines[i], az = lines[i + 1], dx = lines[i + 2] - ax, dz = lines[i + 3] - az, l2 = dx * dx + dz * dz || 1, half = lines[i + 4];
    // nejbližší bod osy k bodu na normále: vzdálenost od ní a poloha podél normály
    const at = (d: number): [number, number] => {
      const x = v.x + v.nx * d, z = v.z + v.nz * d, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)), qx = ax + dx * t, qz = az + dz * t;
      return [Math.hypot(x - qx, z - qz), (qx - v.x) * v.nx + (qz - v.z) * v.nz];
    };
    const [off, along] = at(front);
    if (off < half) { if (along > front + 0.5) edge = Math.min(edge, front); continue; }
    // vzdálenost se po metru normály změní nejvýš o metr, krok proto okraj nepřeskočí
    for (let d = front; d < Math.min(edge, reach);) {
      const gap = at(d)[0] - half;
      if (gap < 0.02) { edge = d; break; }
      d += Math.max(0.02, gap / Math.max(1, Math.hypot(v.nx, v.nz)));
    }
  }
  return edge;
}

/**
 * Zadní hrana koruny: k okraji ulice, nikdy přes něj. Je-li ulice dál než obvyklá šířka `back`, koruna se k ní protáhne
 * jen tam, kde smí (`extend`), a kde se vozovka vzdaluje, vrátí se na obvyklou šířku pozvolna.
 */
export function streetBack(front: number, back: number, edge: number, extend: boolean): number {
  const far = front + REACH;
  if (edge < back || !extend) return Math.max(front + LEAST, Math.min(back, edge));
  return edge <= far ? edge : Math.max(back, far - (edge - far));
}
