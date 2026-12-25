// Zalesněné parky na svazích. OSM vede Petřín, Letenskou stráň, Vítkov nebo svahy Vyšehradu jako park
// (leisure=park), ve skutečnosti jsou to ale husté stromy, ne trávník. Hustotu stromů (worldWorker.buildTrees)
// a barvu země (groundPaint) proto určuje sklon terénu z DMR: strmé místo v parku se chová jako les.
import type { AreaRec, RoadRec } from '../data/types';
import { pointInRing } from '../core/util';

/** sklon (převýšení / vzdálenost), od kterého je park zalesněný (Petřín 15–30 %, Letenská stráň ~30 %) */
export const STEEP_SLOPE = 0.12;
/** podíl strmých míst, od kterého je celý park zalesněný (barva země jako les) */
export const WOODED_SHARE = 0.4;

export type HeightFn = (x: number, z: number) => number;

/** sklon terénu v bodě (centrální diference po `d` m) */
export function slopeAt(h: HeightFn, x: number, z: number, d = 4): number {
  return Math.hypot(h(x + d, z) - h(x - d, z), h(x, z + d) - h(x, z - d)) / (2 * d);
}

function inArea(x: number, z: number, a: AreaRec): boolean {
  if (!pointInRing(x, z, a.p)) return false;
  for (const hole of a.holes ?? []) if (pointInRing(x, z, hole)) return false;
  return true;
}

/** podíl strmých bodů plochy na pravidelné mřížce (nejvýš `n` × `n` vzorků v obdélníku plochy); -1 = bez vzorku */
export function steepShare(a: AreaRec, h: HeightFn, n = 8): number {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < a.p.length; i += 2) { x0 = Math.min(x0, a.p[i]); x1 = Math.max(x1, a.p[i]); z0 = Math.min(z0, a.p[i + 1]); z1 = Math.max(z1, a.p[i + 1]); }
  let inside = 0, steep = 0;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const x = x0 + ((i + 0.5) / n) * (x1 - x0), z = z0 + ((j + 0.5) / n) * (z1 - z0);
    if (!inArea(x, z, a)) continue;
    inside++;
    if (slopeAt(h, x, z) >= STEEP_SLOPE) steep++;
  }
  return inside ? steep / inside : -1;
}

/** označí parky, které leží převážně na svahu (`wooded`); barva země pak odpovídá lesu */
export function markWooded(areas: AreaRec[], h: HeightFn): void {
  for (const a of areas) if (a.k === 'park') a.wooded = steepShare(a, h) >= WOODED_SHARE;
}

const WALK = new Set(['footway', 'pedestrian', 'path', 'cycleway', 'track', 'bridleway']);
const GREEN = new Set<AreaRec['k']>(['park', 'forest', 'scrub', 'orchard', 'vineyard', 'cemetery']);
type Box = readonly [number, number, number, number];
const boxOf = (p: ArrayLike<number>): Box => {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); z0 = Math.min(z0, p[i + 1]); z1 = Math.max(z1, p[i + 1]); }
  return [x0, z0, x1, z1];
};
const inBox = (x: number, z: number, b: Box): boolean => x >= b[0] && x <= b[2] && z >= b[1] && z <= b[3];
/** pojmenovaná pěší ulice se uklízí, i když leží v parku (Vyšehrad, Kampa); výjimkou jsou promenády ve Stromovce */
const PARK_WALKS = new Set(['Královská obora', 'Mecsérova silnice', 'promenáda Anny Politkovské', 'Promenáda Raoula Wallenberga', 'Generála Lázaro Cárdenase']);
/** označí cesty, které vedou převážně parkem nebo lesem (`green`) a po náměstí (`square`); plochy jsou oříznuté dlaždicí, úsek mimo ni nerozhoduje */
export function markGreenPaths(roads: RoadRec[], areas: AreaRec[], x0: number, z0: number, size: number, step = 5): void {
  const boxed = (ok: (a: AreaRec) => boolean) => areas.filter(ok).map((a) => ({ a, box: boxOf(a.p) }));
  const green = boxed((a) => GREEN.has(a.k)), squares = boxed((a) => a.k === 'square');
  for (const r of roads) {
    delete r.green; delete r.square;
    if (!(green.length || squares.length) || !WALK.has(r.t) || r.tunnel) continue;
    const street = r.t === 'pedestrian' && !!r.name && !PARK_WALKS.has(r.name);
    let all = 0, inside = 0, paved = 0;
    for (let i = 0; i + 3 < r.p.length; i += 2) {
      const dx = r.p[i + 2] - r.p[i], dz = r.p[i + 3] - r.p[i + 1], n = Math.max(1, Math.round(Math.hypot(dx, dz) / step));
      for (let k = 0; k < n; k++) {
        const x = r.p[i] + (dx * (k + 0.5)) / n, z = r.p[i + 1] + (dz * (k + 0.5)) / n;
        if (x < x0 || z < z0 || x >= x0 + size || z >= z0 + size) continue;
        all++; if (green.some((g) => inBox(x, z, g.box) && inArea(x, z, g.a))) inside++;
        if (squares.some((g) => inBox(x, z, g.box) && inArea(x, z, g.a))) paved++;
      }
    }
    if (all && !street && inside * 2 >= all) r.green = 1;
    else if (all && paved * 2 >= all) r.square = 1;
  }
}
