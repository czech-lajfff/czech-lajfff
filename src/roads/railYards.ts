// Kolejiště a nástupiště nádraží (data tools/build-rail-yards.ts). Koleje kreslí roadGeometry stejným pásem jako tramvajovou
// trať na štěrku, nástupiště mezi nimi railPlatforms; hra podle stejných řezů počítá výšku, takže se obraz a chůze neliší.
import data from '../data/railPlatforms.json';
import ends from '../data/railPlatformEnds.json';
import levels from '../data/railLevels.json';
import type { TerrainData } from '../data/types';
import { pointInRing } from '../core/util';

type Height = (x: number, z: number) => number;
/** řez nástupištěm: levá a pravá hrana [lx, lz, rx, rz] */
export type PlatformRow = readonly number[];
export interface RailPlatform {
  ref: string; rows: readonly PlatformRow[]; wall?: string;
  /** kudy na nástupiště vedou podchody [x, z] */
  exits: readonly (readonly number[])[];
  /** svítidla v ose [x, z, 1 = zářivka pod zastřešením, 0 = stožár] */
  lamps: readonly (readonly number[])[];
}
export interface RailYard { name: string; box: readonly number[]; height: number; /** služební cesty přes koleje (OSM id) */ service: readonly number[]; platforms: readonly RailPlatform[] }
type YardData = (typeof data.yards)[number];
/** rozteč svítidel (m) a jejich odstup od konce nástupiště */
const LAMP_STEP = 18, LAMP_END = 8;

/** Nástupiště z hran podle OSM a konců podle ortofota ČÚZK (dvě licence, dva soubory). Všechny řezy jsou kolmo na osu nádraží. */
export function trimPlatform({ axis: [ox, oz, ux, uz] }: Pick<YardData, 'axis'>, p: YardData['platforms'][number], [from, to]: readonly number[]): RailPlatform {
  const along = (r: readonly number[]) => (r[0] - ox) * ux + (r[1] - oz) * uz, s = p.rows.map(along);
  const cut = (at: number): number[] => {
    const next = s.findIndex((v) => v >= at), i = next < 0 ? s.length - 1 : Math.max(1, next), t = Math.max(0, Math.min(1, (at - s[i - 1]) / (s[i] - s[i - 1])));
    return p.rows[i].map((v, k) => Math.round((p.rows[i - 1][k] + (v - p.rows[i - 1][k]) * t) * 100) / 100);
  };
  const rows = [cut(from), ...p.rows.filter((_, i) => s[i] > from + 0.5 && s[i] < to - 0.5), cut(to)], lamps: number[][] = [];
  const n = Math.round((to - from - 2 * LAMP_END) / LAMP_STEP);
  for (let k = 0; k <= n; k++) {
    const at = from + LAMP_END + (to - from - 2 * LAMP_END) * k / n, roof = p.roofed.find(([a, b]) => at > a - 1 && at < b + 1);
    // na okraji zastřešení se svítidlo posune celé pod ně, stožár by jím procházel
    const [lx, lz, rx, rz] = cut(roof ? Math.max(roof[0] + 1, Math.min(roof[1] - 1, at)) : at);
    lamps.push([(lx + rx) / 2, (lz + rz) / 2, roof ? 1 : 0]);
  }
  return { ref: p.ref, rows, ...('wall' in p ? { wall: p.wall } : {}), exits: p.exits.filter((q) => { const at = along(q); return at > from && at < to; }), lamps };
}
export const RAIL_YARDS: readonly RailYard[] = data.yards.map((yard) => {
  const own = ends.yards.find((e) => e.name === yard.name)!.ends as Readonly<Record<string, readonly number[]>>;
  return { ...yard, platforms: yard.platforms.map((p) => trimPlatform(yard, p, own[p.ref])) };
});
/** nejmenší výška kolejiště v obdélníku `p` (ČÚZK, proto ve vlastním souboru) */
export interface RailLevel { name: string; y: number; p: readonly number[] }

/** hlava kolejnice nad terénem (m), stejná jako u pásu trati v roadGeometry */
export const RAIL_TOP = 0.07;
/** délka rampy na konci nástupiště (m): sjezd na přechod přes koleje */
export const RAMP = 6;
/** nejvyšší odchylka vynechaného řezu od rovné plochy (m) */
const FLAT = 0.03;

/** leží bod v kolejišti, kde se kreslí všechny koleje z OSM? */
export const inRailYard = (x: number, z: number): boolean => RAIL_YARDS.some(({ box: [x0, z0, x1, z1] }) => x > x0 && x < x1 && z > z0 && z < z1);

/** Služební cesta přes koleje: zůstává jako povrch, chodci po ní nechodí. */
const SERVICE = new Set(RAIL_YARDS.flatMap((y) => y.service));
export const isRailService = (id: number): boolean => SERVICE.has(id);

/** výška svítidla nad nástupištěm; zastřešení začíná 3,65 m nad ním */
export const CANOPY_LAMP = 3.4;
/** jas svítidel nástupiště proti uličním: světlá dlažba a rozteč 18 m, při plném jasu by v Ultra splynula v bílou plochu */
export const PLATFORM_LAMP = 0.6;

/** nástupiště, na kterém bod leží (i s rampou) */
export const railPlatformAt = (x: number, z: number): RailPlatform | undefined => RAIL_YARDS.flatMap((y) => y.platforms)
  .find(({ rows }) => rows.some((b, i) => { const a = rows[i - 1]; return !!a && pointInRing(x, z, [a[0], a[1], a[2], a[3], b[2], b[3], b[0], b[1]]); }));

/** Cesta po nástupišti: osou mezi `from` a `to`, takže nikdo v oblouku nezkracuje přes koleje. */
export function platformWalk({ rows }: RailPlatform, from: readonly number[], to: readonly number[]): [number, number][] {
  const mid = rows.map(([a, b, c, d]): [number, number] => [(a + c) / 2, (b + d) / 2]);
  const along = ([x, z]: readonly number[]) => {
    let best = Infinity, at = 0;
    for (let i = 1; i < mid.length; i++) {
      const [ax, az] = mid[i - 1], dx = mid[i][0] - ax, dz = mid[i][1] - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
      const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
      if (d < best) { best = d; at = i - 1 + t; }
    }
    return at;
  };
  const a = along(from), b = along(to), pts = mid.filter((_, i) => i > Math.min(a, b) + 0.02 && i < Math.max(a, b) - 0.02);
  return [...(a > b ? pts.reverse() : pts), [to[0], to[1]]];
}

/**
 * Pod halou má model terénu prohlubně až 0,9 m (filtr budov v DMR). Uzly mřížky v kolejišti se zvednou na výšku okolních kolejí;
 * volá se před vytvořením workeru, takže stejnou výšku dostane povrch, kolize i vlaky.
 */
export function levelRailYards({ x0, z0, cell, nx, heights }: TerrainData, yards: readonly RailLevel[] = levels.yards): number {
  let raised = 0;
  for (const { y, p } of yards) {
    const xs = p.filter((_, i) => !(i & 1)), zs = p.filter((_, i) => i & 1);
    for (let j = Math.ceil((Math.min(...zs) - z0) / cell); z0 + j * cell <= Math.max(...zs); j++)
      for (let i = Math.ceil((Math.min(...xs) - x0) / cell); x0 + i * cell <= Math.max(...xs); i++) {
        const k = j * nx + i;
        if (heights[k] < y && pointInRing(x0 + i * cell, z0 + j * cell, p)) { heights[k] = y; raised++; }
      }
  }
  return raised;
}

/** řez s výškou horní plochy; první a poslední jsou paty ramp */
export interface PlatformSection { l: [number, number]; r: [number, number]; /** podél osy (m) */ s: number; y: number; ramp: boolean }

/** Nástupiště po řezech nejvýš 12 m: hrana `height` nad hlavou kolejnice, na koncích rampa k zemi. */
export function platformSections({ rows }: RailPlatform, height: number, ground: Height): PlatformSection[] {
  const cut: { l: [number, number]; r: [number, number]; s: number }[] = [];
  let s = 0;
  rows.forEach(([lx, lz, rx, rz], i) => {
    const q = rows[i - 1];
    if (q) {
      const len = Math.hypot(lx + rx - q[0] - q[2], lz + rz - q[1] - q[3]) / 2, n = Math.ceil(len / 12);
      for (let k = 1; k < n; k++) {
        const t = k / n, at = (j: number) => q[j] + (rows[i][j] - q[j]) * t;
        cut.push({ l: [at(0), at(1)], r: [at(2), at(3)], s: s + len * t });
      }
      s += len;
    }
    cut.push({ l: [lx, lz], r: [rx, rz], s });
  });
  const end = (near: number, next: number) => {
    // horní hrana rampy: 6 m od konce, řez mezi nimi se vynechá
    const a = cut[near], b = cut[next], t = Math.min(0.9, RAMP / Math.abs(b.s - a.s)), mix = (p: [number, number], q: [number, number]): [number, number] => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
    return { l: mix(a.l, b.l), r: mix(a.r, b.r), s: a.s + (b.s - a.s) * t };
  };
  const head = end(0, 1), tail = end(cut.length - 1, cut.length - 2);
  const all = [cut[0], head, ...cut.slice(1, -1), tail, cut[cut.length - 1]];
  const base = all.map(({ l, r }) => (ground(...l) + ground(...r)) / 2);
  const full = all.map(({ l, r, s: at }, i) => {
    const ramp = i === 0 || i === all.length - 1;
    return { l, r, s: at, ramp, y: ramp ? base[i] + 0.04 : base[i] + RAIL_TOP + height };
  });
  // řez, který leží na spojnici sousedních (do 3 cm), se nekreslí ani nepočítá
  const kept = [0, 1];
  for (let i = 3; i < full.length - 1; i++) {
    const a = full[kept[kept.length - 1]], b = full[i];
    for (let k = kept[kept.length - 1] + 1; k < i; k++) {
      const q = full[k], t = (q.s - a.s) / (b.s - a.s), off = (u: number, v: number, w: number) => Math.abs(u + (v - u) * t - w);
      if (off(a.y, b.y, q.y) < FLAT && off(a.l[0], b.l[0], q.l[0]) < FLAT && off(a.l[1], b.l[1], q.l[1]) < FLAT && off(a.r[0], b.r[0], q.r[0]) < FLAT && off(a.r[1], b.r[1], q.r[1]) < FLAT) continue;
      kept.push(i - 1); break;
    }
  }
  if (kept[kept.length - 1] < full.length - 2) kept.push(full.length - 2);
  kept.push(full.length - 1);
  return kept.map((i) => full[i]);
}

/** Výška nástupiště v bodě, jinak undefined. Mimo obdélník kolejiště nestojí nic. */
export function platformFloor(ground: Height, yards = RAIL_YARDS): Height {
  const quads = yards.flatMap(({ platforms, height }) => platforms.flatMap((p) => {
    const cut = platformSections(p, height, ground);
    return cut.slice(1).map((b, i) => {
      const a = cut[i], ring = [...a.l, ...a.r, ...b.r, ...b.l], xs = [a.l[0], a.r[0], b.l[0], b.r[0]], zs = [a.l[1], a.r[1], b.l[1], b.r[1]];
      // řezy jsou rovnoběžné: poloha mezi nimi se měří kolmo na ně
      const mx = a.r[1] - a.l[1], mz = a.l[0] - a.r[0];
      return { ring, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs), ax: a.l[0], az: a.l[1], mx, mz, l2: (b.l[0] - a.l[0]) * mx + (b.l[1] - a.l[1]) * mz, ya: a.y, yb: b.y };
    });
  }));
  return (x, z) => {
    if (!inRailYard(x, z)) return -Infinity;
    for (const q of quads) {
      if (x < q.x0 || x > q.x1 || z < q.z0 || z > q.z1 || !pointInRing(x, z, q.ring)) continue;
      const t = Math.max(0, Math.min(1, ((x - q.ax) * q.mx + (z - q.az) * q.mz) / q.l2));
      return q.ya + (q.yb - q.ya) * t;
    }
    return -Infinity;
  };
}
