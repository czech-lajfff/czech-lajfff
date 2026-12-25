// Kde se na zastávce tramvaje stojí: na nástupním ostrůvku, a kde není, na chodníku u kraje vozovky, nikdy ve vozovce ani
// v průjezdu tramvaje. Ostrůvek zasahuje do vozovky z OSM (walkGauge.ts), jeho plochu proto posílá worker světa z hotové
// geometrie silnic. Čistá logika bez three.js a DOM.
import { pointInRing } from '../core/util';
import type { BuildingRec, RoadRec } from '../data/types';
import { STOP_NEAR } from '../roads/walkGauge';
import { onRoad, STOP_POLE_R } from './tramClearance';

/** nejblíž a nejdál od osy koleje (m), krok hledání a volný okraj kolem nohou na ostrůvku a jinde (úzký pruh u koleje nestačí) */
const FROM = 1.65, TO = 14, STEP = 0.2, FOOT = 0.25, ROOM = 0.45;
/** mezi vozovkou a chodníkem bývá holý pruh země: na chodník se kvůli němu couvne nejvýš o tolik (m) */
const BACK = 3.5;
/** nejmenší odstup čekajícího od osy (stopCrowd.ts, waitSlot): o co víc chce, o to dál od hrany chodníku stojí */
const NEAREST = 2.6;
/** ostrůvek platí jen do této vzdálenosti od osy koleje (m) */
const ISLAND = 6;

export interface StandGeo { position: ArrayLike<number>; road: ArrayLike<number>; index: ArrayLike<number> }

/** silnice, které zasahují do `r` m od bodu (výběr pro opakované dotazy na jednom místě) */
export function roadsNear(roads: readonly RoadRec[], x: number, z: number, r: number): RoadRec[] {
  return roads.filter((q) => {
    if (q.bridge) return false;
    const lim = r + q.w / 2;
    for (let i = 2; i < q.p.length; i += 2) {
      if (Math.max(q.p[i - 2], q.p[i]) > x - lim && Math.min(q.p[i - 2], q.p[i]) < x + lim && Math.max(q.p[i - 1], q.p[i + 1]) > z - lim && Math.min(q.p[i - 1], q.p[i + 1]) < z + lim) return true;
    }
    return false;
  });
}

/** zvýšené plochy u zastávek, které leží ve vozovce z OSM (ostrůvky): trojúhelníky [ax, az, bx, bz, cx, cz]… */
export function islandTriangles(geo: readonly (StandGeo | null)[], roads: readonly RoadRec[], stops: readonly { x: number; z: number }[], raised: (kind: number) => boolean): Float32Array {
  const out: number[] = [];
  if (!stops.length) return new Float32Array(0);
  const near = new Set(stops.flatMap((s) => roadsNear(roads, s.x, s.z, STOP_NEAR))), list = [...near];
  for (const g of geo) if (g) for (let i = 0; i < g.index.length; i += 3) {
    const a = g.index[i], b = g.index[i + 1], c = g.index[i + 2], p = g.position;
    if (!raised(Math.round(g.road[a * 4 + 3]) >> 8)) continue;
    const x = (p[3 * a] + p[3 * b] + p[3 * c]) / 3, z = (p[3 * a + 2] + p[3 * b + 2] + p[3 * c + 2]) / 3;
    if (!stops.some((s) => Math.hypot(s.x - x, s.z - z) < STOP_NEAR + 4)) continue;
    const t = [p[3 * a], p[3 * a + 2], p[3 * b], p[3 * b + 2], p[3 * c], p[3 * c + 2]];
    // svislá čela obrubníků nemají v půdorysu plochu
    if (Math.abs((t[2] - t[0]) * (t[5] - t[1]) - (t[4] - t[0]) * (t[3] - t[1])) < 0.02) continue;
    if (onRoad(list, x, z, 0) || onRoad(list, t[0], t[1], 0) || onRoad(list, t[2], t[3], 0) || onRoad(list, t[4], t[5], 0)) out.push(...t);
  }
  return new Float32Array(out);
}

/** leží bod na ploše z `islandTriangles`? */
export function onIsland(tris: ArrayLike<number>, x: number, z: number): boolean {
  for (let i = 0; i < tris.length; i += 6) {
    const e = (a: number, b: number) => (tris[i + b] - tris[i + a]) * (z - tris[i + a + 1]) - (tris[i + b + 1] - tris[i + a + 1]) * (x - tris[i + a]);
    const p = e(0, 2), q = e(2, 4), r = e(4, 0);
    if ((p >= 0 && q >= 0 && r >= 0) || (p <= 0 && q <= 0 && r <= 0)) return true;
  }
  return false;
}

/** leží bod na chodníku, který vede podél zastávky? (nx, nz) = směr napříč; přechod vede napříč, nestojí se na něm */
export function onPavement(roads: readonly RoadRec[], x: number, z: number, nx: number, nz: number): boolean {
  for (const { t, w, p, tunnel } of roads) {
    if (t !== 'footway' || tunnel) continue;
    for (let i = 2; i < p.length; i += 2) {
      const ax = p[i - 2], az = p[i - 1], dx = p[i] - ax, dz = p[i + 1] - az, l = Math.hypot(dx, dz) || 1;
      if (Math.abs(dx * nx + dz * nz) > l * 0.5) continue;
      const k = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (l * l)));
      if (Math.hypot(x - ax - dx * k, z - az - dz * k) < w / 2) return true;
    }
  }
  return false;
}

/**
 * Vzdálenost od osy koleje, kde se dá stát: (x, z) = bod na ose, (nx, nz) = strana nástupu, `want` = kde by člověk stál
 * na širokém nástupišti. Přednost má ostrůvek, pak původní místo mimo vozovku a nakonec nejbližší volná zem.
 * Kde je do `BACK` za tímto místem chodník (`pavement`), stojí se na něm. Null = není kam.
 */
export function standOffset(x: number, z: number, nx: number, nz: number, want: number, island: (x: number, z: number) => boolean, open: (x: number, z: number) => boolean, pavement: (x: number, z: number) => boolean = () => false): number | null {
  const all = (v: number, ok: (x: number, z: number) => boolean, r = FOOT) => [-r, 0, r].every((d) => ok(x + nx * (v + d), z + nz * (v + d)));
  let best = NaN;
  for (let v = FROM; v <= ISLAND; v += STEP) if (all(v, island) && !(Math.abs(best - want) <= Math.abs(v - want))) best = v;
  if (!Number.isNaN(best)) return best;
  let free = all(want, open, ROOM) ? want : NaN;
  for (let v = FROM; Number.isNaN(free) && v <= TO; v += STEP) if (all(v, open, ROOM)) free = v;
  if (Number.isNaN(free)) return null;
  const paved = (v: number) => all(v, pavement) && all(v, open, ROOM);
  for (let v = free; v <= free + BACK; v += STEP) if (paved(v)) {
    // lidé nestojí v jedné řadě na hraně chodníku
    for (let more = Math.max(0, want - NEAREST); more > 0.05; more -= STEP) if (paved(v + more)) return v + more;
    return v;
  }
  return free;
}

const boxes = new WeakMap<readonly BuildingRec[], Float32Array>();
/** domy, které zasahují do `r` m od bodu; přístřešek (roof) a převis nad chodníkem dům není */
export function housesNear(buildings: readonly BuildingRec[], x: number, z: number, r: number): BuildingRec[] {
  let box = boxes.get(buildings);
  if (!box) {
    box = new Float32Array(buildings.length * 4);
    for (const [k, { p }] of buildings.entries()) {
      let [a, b, c, d] = [Infinity, Infinity, -Infinity, -Infinity];
      for (let i = 0; i < p.length; i += 2) { a = Math.min(a, p[i]); b = Math.min(b, p[i + 1]); c = Math.max(c, p[i]); d = Math.max(d, p[i + 1]); }
      box.set([a, b, c, d], k * 4);
    }
    boxes.set(buildings, box);
  }
  const b = box;
  return buildings.filter(({ t, minH = 0 }, k) => t !== 'roof' && minH < 2.5 && x + r > b[k * 4] && z + r > b[k * 4 + 1] && x - r < b[k * 4 + 2] && z - r < b[k * 4 + 3]);
}
/** leží bod v některém z domů? */
export const inHouse = (houses: readonly BuildingRec[], x: number, z: number): boolean =>
  houses.some(({ p, holes }) => pointInRing(x, z, p) && !holes?.some((h) => pointInRing(x, z, h)));

/** načtené dlaždice světa a průjezdný profil tramvají, jak je drží WorldStream */
export interface StandWorld {
  tiles?: { get(key: string): { data: { roads: readonly RoadRec[]; buildings?: readonly BuildingRec[] }; islands?: ArrayLike<number> } | undefined };
  tramClear?: { blocked(x: number, z: number, r: number): boolean } | null;
}

/** místo u zastávky tramvaje ve světě (standOffset nad načtenými dlaždicemi); bez dlaždice zůstane původní. */
export function tramStand(world: StandWorld, x: number, z: number, nx: number, nz: number, want: number): { x: number; z: number } | null {
  const tileAt = (px: number, pz: number) => world.tiles?.get(`${Math.floor(px / 500)},${Math.floor(pz / 500)}`);
  const reach = TO + BACK + 1, here = new Set([-reach, reach].flatMap((a) => [-reach, reach].map((b) => tileAt(x + a, z + b)))), roads: RoadRec[] = [], islands: ArrayLike<number>[] = [], houses: BuildingRec[] = [];
  for (const t of here) if (t) { roads.push(...roadsNear(t.data.roads, x, z, reach)); if (t.islands?.length) islands.push(t.islands); if (t.data.buildings) houses.push(...housesNear(t.data.buildings, x, z, reach)); }
  const free = (px: number, pz: number) => !world.tramClear?.blocked(px, pz, 0);
  const island = (px: number, pz: number) => islands.some((t) => onIsland(t, px, pz)) && free(px, pz);
  const v = standOffset(x, z, nx, nz, want, island, (px, pz) => free(px, pz) && !onRoad(roads, px, pz, 0) && !inHouse(houses, px, pz), (px, pz) => onPavement(roads, px, pz, nx, nz));
  return v === null ? null : { x: x + nx * v, z: z + nz * v };
}

/** označník tramvaje: jako tramStand, ale do průjezdu nesmí ani okraj sloupku; když napříč kolejí místo není, i o kus vedle podél nástupiště */
export function tramPole(world: StandWorld, x: number, z: number, nx: number, nz: number, want: number): { x: number; z: number } | null {
  for (let a = 0; a <= 14; a++) for (const s of a ? [-a, a] : [0]) {
    const p = tramStand(world, x - nz * s, z + nx * s, nx, nz, want);
    if (p && !world.tramClear?.blocked(p.x, p.z, STOP_POLE_R)) return p;
  }
  return null;
}
