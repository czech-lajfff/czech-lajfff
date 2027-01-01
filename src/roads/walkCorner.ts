// Chodník v ostrém rohu křižovatky: pás podél silnice se tam rozbíhá do vozovky druhé ulice dřív, než končí obvyklé
// kolmé vynechání (`junctionIntervals`). Chodník se proto uřízne podél její hrany.
import { coordKey } from './roadGeometry';
import type { RoadRec } from '../data/types';

/** úsek podél osy, kde část šířky chodníku leží ve vozovce sousední silnice */
export interface WalkCorner {
  from: number; to: number; breaks: number[];
  driven: (x: number, z: number) => boolean;
  /** u velmi ostrého úhlu je vnější okraj nejdřív až za druhou ulicí: tenhle kus se nekreslí */
  beyond?: readonly [number, number];
}

/** dál od uzlu už pás nehledáme (dvě téměř souběžné silnice mají chodník jen na vnějších stranách) */
const REACH = 40;
const STEP = 0.5;

const inside = (p: ArrayLike<number>, half: number, x: number, z: number): boolean => {
  for (let i = 2; i < p.length; i += 2) {
    const ax = p[i - 2], az = p[i - 1], dx = p[i] - ax, dz = p[i + 1] - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    if (Math.hypot(x - ax - dx * t, z - az - dz * t) < half) return true;
  }
  return false;
};

/**
 * Rohy na straně `sg` (1 = vpravo) silnice `r`; chodník sahá od `u0` do `u1` m od osy, `skipped` jsou úseky v křižovatkách,
 * které se nekreslí vůbec. `others` vrací silnice se stejným id cesty, po kterých jezdí auta.
 */
export function walkCorners(r: RoadRec, sg: 1 | -1, u0: number, u1: number, junctions: ReadonlyMap<number, { id: number }[]>,
  others: (id: number) => readonly RoadRec[], skipped: readonly [number, number][]): WalkCorner[] {
  const p = r.p, n = p.length >> 1, cum = [0], out: WalkCorner[] = [];
  for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]));
  const point = (s: number, u: number): [number, number] => {
    let i = 1;
    while (i < n - 1 && cum[i] < s) i++;
    const l = cum[i] - cum[i - 1] || 1, t = (s - cum[i - 1]) / l;
    const ax = p[i * 2 - 2], az = p[i * 2 - 1], dx = p[i * 2] - ax, dz = p[i * 2 + 1] - az;
    return [ax + dx * t - (dz / l) * u * sg, az + dz * t + (dx / l) * u * sg];
  };
  for (let i = 0; i < n; i++) {
    const list = junctions.get(coordKey(p[i * 2], p[i * 2 + 1]));
    if (!list) continue;
    const near = list.flatMap((j) => j.id === r.id ? [] : others(j.id));
    if (!near.length) continue;
    const driven = (x: number, z: number) => near.some((q) => inside(q.p, q.w / 2, x, z));
    const own = skipped.filter(([a, b]) => cum[i] > a && cum[i] < b);
    for (const dir of [1, -1] as const) {
      const start = dir > 0 ? Math.max(cum[i], ...own.map((v) => v[1])) : Math.min(cum[i], ...own.map((v) => v[0]));
      const room = Math.min(REACH, dir > 0 ? cum[n - 1] - start : start);
      const hit = (d: number, u: number) => driven(...point(start + d * dir, u));
      if (room < 0.1 || (!hit(0, u0) && !hit(0, u1))) continue;
      /** hranice mezi vzdáleností `a`, kde bod ve vozovce (ne)leží, a `b`, kde je to naopak */
      const edge = (a: number, b: number, u: number) => {
        const was = hit(a, u);
        for (let k = 0; k < 7; k++) { const m = (a + b) / 2; if (hit(m, u) === was) a = m; else b = m; }
        return [a, b] as const;
      };
      /** kde bod ve vozovce končí, hledá se od vzdálenosti `d`, kde v ní leží */
      const leave = (d: number, u: number) => {
        let a = d, b = Math.min(room, d + STEP);
        while (b < room && hit(b, u)) { a = b; b = Math.min(room, b + STEP); }
        return hit(b, u) ? room : edge(a, b, u)[1] + 0.02;
      };
      // kde hrana vozovky protne vnitřní a vnější okraj chodníku
      const inner = hit(0, u0) ? leave(0, u0) : 0;
      let enter = 0;
      if (inner && !hit(0, u1)) {
        let d = STEP;
        while (d < inner && !hit(d, u1)) d += STEP;
        if (d < inner) enter = edge(d - STEP, d, u1)[1] + 0.02;
      }
      const ends = [inner, enter || hit(0, u1) ? leave(enter, u1) : 0];
      const reach = Math.max(...ends), low = Math.min(...ends);
      if (reach < 0.15) continue;
      // u zakřivené vozovky pár bodů mezi oběma průsečíky
      const mid = Array.from({ length: Math.ceil((reach - low) / 3) - 1 }, (_, k) => low + 3 * (k + 1));
      const at = [0, ...(enter ? [enter] : []), low, ...mid, reach].map((d) => start + d * dir);
      out.push({ from: Math.min(start, start + reach * dir), to: Math.max(start, start + reach * dir), breaks: at, driven,
        ...(enter && { beyond: [Math.min(start, start + enter * dir), Math.max(start, start + enter * dir)] as const }) });
    }
  }
  const beside = (BESIDE[r.id] ?? []).flatMap(others);
  if (!beside.length) return out;
  const length = cum[n - 1], near = (x: number, z: number) => beside.some((q) => inside(q.p, q.w / 2, x, z));
  // Rohy u uzlů zůstávají (kvůli `beyond` a přesným průsečíkům), jen ořezávají i proti sousedům. Za nimi úsek přes celou
  // silnici: `trimmedWalk` bere v každém místě první, který ho pokrývá, takže platí jen mimo rohy.
  return [...out.map((c) => ({ ...c, driven: (x: number, z: number) => c.driven(x, z) || near(x, z) })),
    { from: 0, to: length, breaks: Array.from({ length: Math.ceil(length / STEP) + 1 }, (_, k) => Math.min(length, k * STEP)), driven: near }];
}

/**
 * Vidlice, kde chodník leží ve vozovce silnice, se kterou nemá společný uzel (Pod Krejcárkem u cyklomostu: navazující
 * úsek opačného směru je hned vedle). Takový chodník se po celé délce uřízne podél vozovek vyjmenovaných cest.
 */
const BESIDE: Readonly<Record<number, readonly number[]>> = {
  1216459363: [1235259288, 566826592],
  1235259288: [1216459363, 4882863],
  4882863: [1235259288],
};

/** co z příčného řezu [u0, u1] zbývá mimo vozovku; null = nic */
export function clipWalk(u0: number, u1: number, driven: (u: number) => boolean): { u0: number; u1: number } | null {
  const a = driven(u0), b = driven(u1);
  if (a && b) return null;
  if (!a && !b) return { u0, u1 };
  let free = a ? u1 : u0, wet = a ? u0 : u1;
  for (let k = 0; k < 9; k++) { const m = (free + wet) / 2; if (driven(m)) wet = m; else free = m; }
  return a ? { u0: free, u1 } : { u0, u1: free };
}
