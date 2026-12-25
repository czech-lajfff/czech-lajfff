// Vozovky cizích silnic pro rozmístění lamp: lampa odsazená od osy své silnice nesmí stát v jízdním pruhu sousední.
import type { RoadRec } from '../data/types';

/** vozovky všech druhů; pěší zóny a cesty mají lampu na okraji vlastní plochy */
const DRIVEN = /^(motorway|trunk|primary|secondary|tertiary)(_link)?$|^(unclassified|residential|living_street|service|busway|track)$/;
/** cesty, které mohou být přechodem, a poloviční šířka přechodu s rezervou na sloup (zebra má 3,2 m) */
const FOOT = /^(footway|path|cycleway|bridleway)$/, ZEBRA = 1.8;
/** o kolik přechod přesahuje kraj vozovky (m) */
const KERB = 1.5;
/** o kolik smí sloup zasahovat za okraj vozovky (m): šířky z OSM jsou zaokrouhlené */
const EDGE = 0.3;
const CELL = 24;
const key = (i: number, j: number) => (i + 32768) * 65536 + (j + 32768);

type Piece = [road: RoadRec, i: number, foot: boolean];
type Lanes = Map<number, Piece[]>;
/** mřížka úseků dlaždice zanikne spolu s jejím polem silnic; staví se jednou, ne při každém rozmístění souseda */
const cache = new WeakMap<readonly RoadRec[], Lanes>();

/** Připraví mřížku jedné dlaždice. Mosty a tunely jsou v jiné výšce. */
export function prepareLanes(roads: readonly RoadRec[]): void {
  if (cache.has(roads)) return;
  const grid: Lanes = new Map();
  for (const r of roads) {
    const foot = FOOT.test(r.t);
    if (r.tunnel || r.bridge || !(foot || DRIVEN.test(r.t))) continue;
    const { p } = r, lim = foot ? ZEBRA : r.w / 2 + KERB;
    for (let i = 2; i < p.length; i += 2) {
      const x0 = Math.floor((Math.min(p[i - 2], p[i]) - lim) / CELL), x1 = Math.floor((Math.max(p[i - 2], p[i]) + lim) / CELL);
      const z0 = Math.floor((Math.min(p[i - 1], p[i + 1]) - lim) / CELL), z1 = Math.floor((Math.max(p[i - 1], p[i + 1]) + lim) / CELL);
      for (let a = x0; a <= x1; a++) for (let b = z0; b <= z1; b++) { const k = key(a, b), list = grid.get(k); if (list) list.push([r, i, foot]); else grid.set(k, [[r, i, foot]]); }
    }
  }
  cache.set(roads, grid);
}

const cellOf = (x: number, z: number) => key(Math.floor(x / CELL), Math.floor(z / CELL));
/** poloha nejbližšího bodu úseku (končí souřadnicí `i`) k (x, z): 0 = začátek, 1 = konec */
function along([{ p }, i]: Piece, x: number, z: number): number {
  const ax = p[i - 2], az = p[i - 1], dx = p[i] - ax, dz = p[i + 1] - az;
  return Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
}
function away(s: Piece, x: number, z: number): number {
  const [{ p }, i] = s, t = along(s, x, z);
  return Math.hypot(x - p[i - 2] - (p[i] - p[i - 2]) * t, z - p[i - 1] - (p[i + 1] - p[i - 1]) * t);
}

/** (x, z, edge): id silnic, v jejichž vozovce bod leží (`edge` = o kolik smí zasahovat za její kraj), a záporná id cest, které tam tvoří přechod */
export type RoadwaysAt = (x: number, z: number, edge?: number) => number[];

/** Dotaz na silnice daných dlaždic. Kusy silnic přesahují hranici dlaždice až o 50 m, proto se přechod hledá ve všech. */
export function roadwaysAt(tiles: readonly (readonly RoadRec[])[]): RoadwaysAt {
  for (const roads of tiles) prepareLanes(roads);
  const grids = tiles.map((roads) => cache.get(roads)!).filter((g) => g.size), crossed = new Map<RoadRec, Set<number>>();
  /** id silnic, jejichž osu cesta protíná; zjišťuje se, až když u ní má stát lampa */
  const crosses = (r: RoadRec): Set<number> => {
    let ids = crossed.get(r);
    if (ids) return ids;
    crossed.set(r, ids = new Set());
    const { p } = r;
    for (let i = 2; i < p.length; i += 2) {
      const n = Math.max(1, Math.ceil(Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1])));
      for (let j = 0; j <= n; j++) {
        const x = p[i - 2] + (p[i] - p[i - 2]) * j / n, z = p[i - 1] + (p[i + 1] - p[i - 1]) * j / n, k = cellOf(x, z);
        for (const g of grids) for (const s of g.get(k) ?? []) if (!s[2] && !ids.has(s[0].id) && away(s, x, z) < 0.6) ids.add(s[0].id);
      }
    }
    return ids;
  };
  return (x, z, edge = EDGE) => {
    const found: number[] = [], k = cellOf(x, z);
    for (const g of grids) for (const s of g.get(k) ?? []) {
      const [r, i, foot] = s, d = away(s, x, z);
      if (!foot) { if (d < r.w / 2 - edge) found.push(r.id); continue; }
      if (d >= ZEBRA) continue;
      const ids = crosses(r);
      if (!ids.size) continue;
      const t = along(s, x, z), qx = r.p[i - 2] + (r.p[i] - r.p[i - 2]) * t, qz = r.p[i - 1] + (r.p[i + 1] - r.p[i - 1]) * t, q = cellOf(qx, qz);
      if (grids.some((o) => o.get(q)?.some((c) => ids.has(c[0].id) && away(c, qx, qz) < c[0].w / 2 + KERB))) found.push(-r.id);
    }
    return found;
  };
}

/** Leží bod uvnitř vozovky jiné silnice než `own` (null = lampa náměstí) nebo na přechodu? Táž silnice rozdělená hranicí dlaždice má stejné id. */
export function foreignRoadway(tiles: readonly (readonly RoadRec[])[], at = roadwaysAt(tiles)): (own: RoadRec | null, x: number, z: number) => boolean {
  return (own, x, z) => !own?.bridge && !own?.tunnel && at(x, z).some((id) => id !== own?.id);
}
