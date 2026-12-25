import { wallPassages } from './cityWalls';

/**
 * Průrazy hradeb v celé výšce. Trať lanovky na Petřín (OSM 377656138) protíná Hladovou zeď (OSM 1132256447), v datech ale
 * zeď přerušení nemá a vůz by projel plným zdivem. Průchod pro pěší nestačí, střecha vozu sahá nad korunu.
 * Obrys se proto hned po načtení rozdělí na dvě zdi: geometrie, vzdálené bloky i kolize pak mají stejný otvor.
 */
interface WallGap { /** dva body osy trati na lících zdi */ a: readonly [number, number]; b: readonly [number, number]; half: number }
const GAPS: ReadonlyMap<number, WallGap> = new Map([
  [1132256447, { a: [-1723.47, 611.14], b: [-1725.12, 611.59], half: 2.6 }],
]);
/** přesah osy za líce, aby obě hrany otvoru zeď celou přeťaly (m) */
const REACH = 3;

/** Obrys rozdělený pruhem `half` na obě strany od osy; null, když ho pruh nepřetíná právě jednou. */
export function splitWall(p: ArrayLike<number>, { a, b, half }: WallGap): [number[], number[]] | null {
  const n = p.length / 2, l = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / l, uz = (b[1] - a[1]) / l;
  const cuts = [half, -half].map((d) => {
    const line = [a[0] - ux * REACH - uz * d, a[1] - uz * REACH + ux * d, b[0] + ux * REACH - uz * d, b[1] + uz * REACH + ux * d];
    const hits = wallPassages(p, [line]);
    if (hits.length !== 1) return null;
    return hits[0].edges.map((edge, k) => {
      const j = (edge + 1) % n, ax = p[edge * 2], az = p[edge * 2 + 1], dx = p[j * 2] - ax, dz = p[j * 2 + 1] - az;
      const t = hits[0].at[k] / Math.hypot(dx, dz);
      return { edge, at: edge + t, x: ax + dx * t, z: az + dz * t };
    }).sort((q, r) => q.at - r.at);
  });
  const [c, d] = cuts;
  if (!c || !d) return null;
  const side = ([q, r]: typeof c, other: number): number[] => {
    // z obou oblouků obrysu mezi průsečíky patří zdi ten, na kterém neleží druhá hrana otvoru
    const [from, to] = other > q.at && other < r.at ? [r, q] : [q, r];
    const out = [from.x, from.z];
    for (let i = from.edge; i !== to.edge || (to.at < from.at && out.length === 2); ) { i = (i + 1) % n; out.push(p[i * 2], p[i * 2 + 1]); }
    out.push(to.x, to.z);
    return out;
  };
  return [side(c, d[0].at), side(d, c[0].at)];
}

/**
 * Rozdělí známé zdi v seznamu; druhá část přijde na konec, pořadí ostatních domů se nemění. Obě si pamatují původní obrys `whole`:
 * cimbuří se kreslí do 60 m od obálky čtvrtiny dlaždice, v různých čtvrtinách by z dálky zmizelo.
 */
export function cutWallGaps<T extends { id: number; p: ArrayLike<number>; whole?: ArrayLike<number> }>(buildings: T[]): void {
  for (const b of [...buildings]) {
    const gap = GAPS.get(b.id), parts = gap && splitWall(b.p, gap);
    if (!parts) continue;
    const typed = (q: number[]) => (b.p instanceof Float32Array ? Float32Array.from(q) : q) as T['p'];
    b.whole = b.p;
    b.p = typed(parts[0]);
    buildings.push({ ...b, p: typed(parts[1]) });
  }
}
