import type { TerrainData } from '../data/types';
import type { LockKind } from './lockCycle';
import type { RiverMask } from './river';

type XZ = readonly [number, number];
type Gate = readonly [XZ, XZ];
interface SiteSpec {
  kind: LockKind;
  /** Oba konce vrat ve stejném pořadí při pohledu po proudu. */
  upper: Gate;
  lower: Gate;
  middle?: Gate;
  pools: readonly [upper: string, lower: string];
}
// © OpenStreetMap contributors (ODbL): waterway=lock_gate, viz docs/visuals/plavebni-komory.md.
const SITES: readonly SiteSpec[] = [
  { kind: 'smichov', upper: [[-914.6, 972.6], [-903.4, 971.6]],
    middle: [[-925.4, 866.5], [-910.1, 865.2]], lower: [[-927.5, 790], [-916, 789]], pools: ['modrany', 'staromestsky'] },
  { kind: 'manes', upper: [[-594.1, 1207], [-582, 1205]],
    lower: [[-606.7, 1146.1], [-594.1, 1143.7]], pools: ['modrany', 'sitkov'] },
  { kind: 'stvanice-mala', upper: [[1142.7, -824.4], [1144.1, -813.4]],
    middle: [[1204.7, -832], [1206.3, -820.5]], lower: [[1260.6, -839], [1261.6, -825.8]], pools: ['staromestsky', 'stvanice'] },
  { kind: 'stvanice-velka', upper: [[1145, -806.1], [1146.4, -795.2]],
    middle: [[1249.8, -818.9], [1251.4, -807.9]], lower: [[1326.1, -829.6], [1327.4, -817.1]], pools: ['staromestsky', 'stvanice'] },
];

export const midpoint = ([a, b]: Gate): XZ => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
export const SMICHOV_APPROACH = [-928.3, 677.3, ...midpoint(SITES[0].lower),
  ...midpoint(SITES[0].upper), -894.5, 1103.2];

interface LockOutline {
  /** Čtyři vrcholy v pořadí, dovolují rozřezat i trojúhelník, který sahá přes celou komoru. */
  outline: readonly XZ[];
  box: readonly [number, number, number, number];
}

export interface LockSite extends SiteSpec, LockOutline {
  high: number;
  low: number;
  /** Přesná hladina rejdy hned za hranou vrat, kde starý řez a rastr mohou ležet na nesprávné straně. */
  approaches: (LockOutline & { level: number })[];
}

function bounds(outline: readonly XZ[]): LockOutline {
  const xs = outline.map(([x]) => x), zs = outline.map(([, z]) => z);
  return { outline, box: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)] };
}

export function lockSites(river: RiverMask): LockSite[] {
  return SITES.flatMap((s) => {
    const hi = river.pools.findIndex((p) => p.id === s.pools[0]);
    const lo = river.pools.findIndex((p) => p.id === s.pools[1]);
    if (hi < 0 || lo < 0) return [];
    // Ruční řez u Staroměstského jezu v současných datech zasahuje za dělicí zeď.
    // Dolní rejda Smíchova je proto ve hře součástí výše položené zdrže. Otevřená vrata
    // musí mít z obou stran stejnou hladinu, i když mapa ještě neodpovídá vodnímu dílu.
    const approach = s.kind === 'smichov' ? river.pool(SMICHOV_APPROACH[0], SMICHOV_APPROACH[1]) : 0;
    const low = approach && river.levels[approach] < river.levels[hi + 1] ? river.levels[approach] : river.levels[lo + 1];
    // Půdorys zasahuje o 1,2 m pod bok zdi, aby za ní nezůstal proužek neměnné hladiny.
    const spread = ([a, b]: Gate): Gate => {
      const t = 1.2 / Math.hypot(b[0] - a[0], b[1] - a[1]), dx = (b[0] - a[0]) * t, dz = (b[1] - a[1]) * t;
      return [[a[0] - dx, a[1] - dz], [b[0] + dx, b[1] + dz]];
    };
    const up = spread(s.upper), dn = spread(s.lower);
    const high = river.levels[hi + 1];
    // Dvě buňky pokryjí posun lomeného řezu i chybu způsobenou jeho zaokrouhlením do rastru.
    // Rejda je od hrany vrat vždy na své hladině; při otevření se na ni dorovná komora.
    const apron = ([a, b]: Gate, level: number) => {
      const t = 2 * river.cell / Math.hypot(b[0] - a[0], b[1] - a[1]);
      const dx = (a[1] - b[1]) * t, dz = (b[0] - a[0]) * t;
      return { ...bounds([a, b, [b[0] + dx, b[1] + dz], [a[0] + dx, a[1] + dz]]), level };
    };
    return [{ ...s, high, low, ...bounds([up[0], dn[0], dn[1], up[1]]),
      approaches: [apron(up, high), apron([dn[1], dn[0]], low)] }];
  });
}

function side(a: XZ, b: XZ, x: number, z: number) {
  return (b[0] - a[0]) * (z - a[1]) - (b[1] - a[1]) * (x - a[0]);
}

/** Půdorysy jsou po směru hodinových ručiček při pohledu shora (z roste k jihu). */
export function inLock(site: LockOutline, x: number, z: number, padding = 0): boolean {
  const [x0, z0, x1, z1] = site.box;
  if (x < x0 - padding || x > x1 + padding || z < z0 - padding || z > z1 + padding) return false;
  return site.outline.every((a, i, p) => {
    const b = p[(i + 1) % p.length];
    return side(a, b, x, z) >= -padding * Math.hypot(b[0] - a[0], b[1] - a[1]);
  });
}

/** Řez terénu končí tolik metrů za lícem stěny: za ním ho kryje koruna (RiverLocks), obrys komory sahá 1,2 m za líc. */
const CUT_BEHIND = 0.5;

/** Lichoběžník komory [střed x, z, směr x, z] a [půl délky, půl šířky uprostřed, její růst na metr po proudu], ve kterém se terén nekreslí: dno je rovné a stěny svislé. */
export function lockCut({ upper: [a, b], lower: [c, d] }: Pick<SiteSpec, 'upper' | 'lower'>): { axis: [number, number, number, number]; half: [number, number, number] } {
  const [ux, uz] = midpoint([a, b]), [lx, lz] = midpoint([c, d]), l = Math.hypot(lx - ux, lz - uz), tx = (lx - ux) / l, tz = (lz - uz) / l;
  const across = (p: XZ, q: XZ) => Math.abs((q[1] - p[1]) * tx - (q[0] - p[0]) * tz);
  return { axis: [(ux + lx) / 2, (uz + lz) / 2, tx, tz], half: [l / 2, (across(a, b) + across(c, d)) / 4 + CUT_BEHIND, (across(c, d) - across(a, b)) / 2 / l] };
}

export const inLockCut = ({ axis: [x0, z0, tx, tz], half: [l, w, k] }: ReturnType<typeof lockCut>, x: number, z: number): boolean => {
  const s = (x - x0) * tx + (z - z0) * tz;
  return Math.abs(s) < l && Math.abs((z - z0) * tx - (x - x0) * tz) < w + k * s;
};

/** Vnitřek a vnější kusy konvexní plochy bez překryvu. Pro každý řez pracujeme jen s dosud vnitřním kusem. */
export function partitionLock(poly: number[], site: LockOutline): { inside: number[]; outside: number[][] } {
  const outside: number[][] = [];
  let inside = poly;
  for (let k = 0; k < site.outline.length && inside.length; k++) {
    const a = site.outline[k], b = site.outline[(k + 1) % site.outline.length];
    const sides = inside.filter((_, i) => i % 2 === 0).map((x, i) => side(a, b, x, inside[2 * i + 1]));
    if (sides.every((s) => s >= -1e-6)) continue;
    if (sides.every((s) => s <= 1e-6)) { outside.push(inside); inside = []; break; }
    const p: number[] = [], m: number[] = [];
    for (let i = 0; i < sides.length; i++) {
      const j = (i + 1) % sides.length, si = sides[i], sj = sides[j];
      const x = inside[i * 2], z = inside[i * 2 + 1];
      if (si >= 0) p.push(x, z);
      if (si <= 0) m.push(x, z);
      if (si * sj < 0) {
        const t = si / (si - sj);
        const qx = x + (inside[j * 2] - x) * t, qz = z + (inside[j * 2 + 1] - z) * t;
        p.push(qx, qz); m.push(qx, qz);
      }
    }
    if (m.length >= 6) outside.push(m);
    inside = p.length >= 6 ? p : [];
  }
  // Pokud se vnitřek nenašel, není třeba kreslit vnější kusy zvlášť.
  return inside.length ? { inside, outside } : { inside, outside: [poly] };
}

/** DMR v komoře spoléhá na pevný řez, dna na horní straně Štvanice by po vypuštění vyčnívala.
 *  Před vytvořením textury upravíme jen vodní buňky uvnitř komory; nikoli koruny zdí/ostrovy. */
export function deepenLocks(data: TerrainData, river: RiverMask, sites: LockSite[]): void {
  const { x0, z0, cell, nx, nz, heights } = data;
  for (const site of sites) {
    const [xa, za, xb, zb] = site.box;
    const pad = site.kind.startsWith('stvanice') ? data.cell * 0.65 : 0;
    for (let iz = Math.max(0, Math.ceil((za - pad - z0) / cell)); iz <= Math.min(nz - 1, Math.floor((zb + pad - z0) / cell)); iz++) {
      const z = z0 + iz * cell;
      for (let ix = Math.max(0, Math.ceil((xa - pad - x0) / cell)); ix <= Math.min(nx - 1, Math.floor((xb + pad - x0) / cell)); ix++) {
        const x = x0 + ix * cell;
        if (inLock(site, x, z, pad) && river.isWater(x, z)) {
          const i = iz * nx + ix;
          heights[i] = Math.min(heights[i], site.low - 2.8);
        }
      }
    }
  }
}
