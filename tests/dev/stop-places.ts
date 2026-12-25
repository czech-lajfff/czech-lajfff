// Kde stojí označník a čekající lidé na zastávkách tramvají (bez prohlížeče): na chodníku či ostrůvku, ve vozovce, v průjezdu
// tramvaje, nebo jinde na zemi. Plochy bere z geometrie, kterou staví worker světa. Vypíše počty a nejhorší místa.
// Použití: npx vite-node tests/dev/stop-places.ts [--top=20] [--jen=Želivského] [--drive] (původní místa bez stopStand.ts) [--druh=bus|trolleybus]
import { readFileSync, existsSync } from 'node:fs';
import { decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import type { TileData, TransitData } from '../../src/data/types';
import { RoadIndex } from '../../src/roads/workerRoads';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { KIND, type RoadGeo } from '../../src/roads/roadGeometry';
import { edgeTileKeys } from '../../src/roads/walkGauge';
import { onRoad, STOP_POLE_R, TramClearance, tramTileKeys } from '../../src/transit/tramClearance';
import { rightOf, STOP_SIDE } from '../../src/transit/trackGeom';
import { waitSlot, type StopKind } from '../../src/transit/stopCrowd';
import { onIsland, tramPole, tramStand } from '../../src/transit/stopStand';
import { Polyline } from '../../src/core/util';
import { roadTrack } from '../../src/transit/laneShift';
import { tramTrack } from '../../src/transit/tramTrack';
import { stopsAlong } from '../../src/transit/transitMotion';
import { toLatLon } from '../../src/geo/proj';

const arg = (k: string, d = '') => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const T = 500, keyOf = (x: number, z: number) => `${Math.floor(x / T)},${Math.floor(z / T)}`;
const terrain = decodeTerrain(readFileSync('public/data/terrain.bin')), index = new RoadIndex(readRoads());
const transit = JSON.parse(readFileSync('public/data/transit.json', 'utf8')) as TransitData;
const trams = transit.routes.filter((r) => r.mode === 'tram');
index.tramStops = trams.flatMap((r) => r.variants.flatMap((v) => v.stops));
index.busStops = transit.routes.filter((r) => r.mode === 'bus').flatMap((r) => r.variants.flatMap((v) => v.stops));
const shapes = trams.flatMap((r) => r.variants.map((v) => v.shape)), tramKeys = new Set(tramTileKeys(shapes)), clear = new TramClearance(shapes);
const tiles = new Map<string, TileData | null>();
const tile = (k: string): TileData | null => {
  let t = tiles.get(k);
  if (t === undefined) { const [x, z] = k.split(',').map(Number), f = `public/data/world/${tileFile(x, z)}`; t = existsSync(f) ? decodeTile(readFileSync(f)) : null; tiles.set(k, t); if (t) clear.addTile(k, t.rails); }
  return t;
};
type Tri = [number, number, number, number, number, number, number];
const cells = new Map<string, Map<number, Tri[]> | null>(), islands = new Map<string, Float32Array | undefined>();
const old = process.argv.includes('--drive'), world = { tiles: { get: (k: string) => { const t = tile(k); if (!t) return undefined; surface(k); return { data: t, islands: islands.get(k) }; } }, tramClear: clear };
const RAISED = new Set<number>([KIND.sidewalk, KIND.mosaic, KIND.curb]), WALK = new Set<number>([KIND.footway, KIND.pedestrian]);
const surface = (k: string) => {
  let c = cells.get(k);
  if (c !== undefined) return c;
  const t = tile(k); if (!t) { cells.set(k, null); return null; }
  const edge = edgeTileKeys(t.roads, t.tx, t.tz, T).filter((q) => tramKeys.has(q)).flatMap((q) => tile(q)?.rails ?? []);
  c = new Map();
  const built = index.build(t, terrain, undefined, edge) as (RoadGeo | null)[];
  islands.set(k, built.find((g) => g?.islands)?.islands);
  for (const q of built) if (q) for (let i = 0; i < q.index.length; i += 3) {
    const [a, b, d] = [q.index[i], q.index[i + 1], q.index[i + 2]], kind = Math.round(q.road[a * 4 + 3]) >> 8;
    if (!RAISED.has(kind) && !WALK.has(kind)) continue;
    const p = q.position, tri: Tri = [p[3 * a], p[3 * a + 2], p[3 * b], p[3 * b + 2], p[3 * d], p[3 * d + 2], RAISED.has(kind) ? 1 : 0];
    for (let x = Math.floor(Math.min(tri[0], tri[2], tri[4]) / 8); x <= Math.floor(Math.max(tri[0], tri[2], tri[4]) / 8); x++) for (let z = Math.floor(Math.min(tri[1], tri[3], tri[5]) / 8); z <= Math.floor(Math.max(tri[1], tri[3], tri[5]) / 8); z++) {
      const n = x * 65536 + z, l = c.get(n); if (l) l.push(tri); else c.set(n, [tri]);
    }
  }
  cells.set(k, c);
  return c;
};
/** druh místa: chodnik (zvýšená plocha), cesta (pěší), vozovka, prujezd, zem */
function place(x: number, z: number, r = 0): 'chodník' | 'cesta' | 'vozovka' | 'průjezd' | 'země' {
  const k = keyOf(x, z), t = tile(k);
  if (clear.blocked(x, z, r)) return 'průjezd';
  let walk = false;
  for (const p of surface(k)?.get(Math.floor(x / 8) * 65536 + Math.floor(z / 8)) ?? []) {
    const e = (i: number, j: number) => (p[j] - p[i]) * (z - p[i + 1]) - (p[j + 1] - p[i + 1]) * (x - p[i]);
    const a = e(0, 2), b = e(2, 4), c = e(4, 0);
    if ((a >= 0 && b >= 0 && c >= 0) || (a <= 0 && b <= 0 && c <= 0)) { if (p[6]) return 'chodník'; walk = true; }
  }
  if (t && onRoad(t.roads.filter((q) => !q.bridge), x, z, 0)) return 'vozovka';
  return walk ? 'cesta' : 'země';
}

interface Stop { name: string; x: number; z: number; h: number }
const stops: Stop[] = [], mode = arg('druh', 'tram') as StopKind;
for (const r of transit.routes) if (r.mode === mode) for (const v of r.variants) {
  if (v.shape.length < 4) continue;
  // stejné trasy a místa zastavení jako ve hře (Transit.ts)
  const track = new Polyline(mode === 'tram' ? tramTrack(r, v) : roadTrack(r, v)), at = stopsAlong(track, v.stops);
  for (const [i, s] of v.stops.entries()) {
    const [x, z, h] = track.sample(at[i]);
    if (!stops.some((q) => Math.hypot(q.x - x, q.z - z) < 6 && Math.cos(q.h - h) > 0.8)) stops.push({ name: s.name, x, z, h });
  }
}
for (const s of stops) for (const k of new Set([-10, 10].flatMap((a) => [-10, 10].map((b) => keyOf(s.x + a, s.z + b))))) tile(k);
const only = arg('jen'), poles: Record<string, number> = {}, people: Record<string, number> = {}, bad: { s: Stop; pole: string; road: number; gauge: number }[] = [];
const widths: { name: string; x: number; z: number; w: number }[] = [];
let n = 0, wrongPeople = 0, onIsle = 0;
for (const s of stops) {
  if (only && !s.name.includes(only)) continue;
  if (!tile(keyOf(s.x, s.z))) continue;
  n++;
  const [rx, rz] = rightOf(s.h), px = s.x + rx * STOP_SIDE, pz = s.z + rz * STOP_SIDE, roads = tile(keyOf(px, pz))?.roads ?? [];
  const at = !old && tramPole(world, s.x, s.z, rx, rz, STOP_SIDE) || clear.fitStop(px, pz, rx, rz, STOP_POLE_R, (x, z) => !onRoad(roads, x, z)), pole = at ? place(at.x, at.z, STOP_POLE_R) : 'vynechaný';
  poles[pole] = (poles[pole] ?? 0) + 1;
  let road = 0, gauge = 0, isle = 0;
  for (let i = 0; i < 12; i++) {
    const w = waitSlot(i, mode, (i % 4) / 3), ax = s.x - Math.sin(s.h) * w.along, az = s.z - Math.cos(s.h) * w.along;
    const q = old ? { x: ax + rx * w.side, z: az + rz * w.side } : tramStand(world, ax, az, rx, rz, w.side), p = q ? place(q.x, q.z) : 'nikdo';
    people[p] = (people[p] ?? 0) + 1; if (q && onIsland(islands.get(keyOf(q.x, q.z)) ?? [], q.x, q.z)) isle++;
    if (p === 'vozovka') road++; if (p === 'průjezd') gauge++;
  }
  if (isle) {
    onIsle++;
    // šířka ostrůvku napříč ve čtyřech místech nástupiště, prostřední hodnota
    const across = [4, 10, 16, 22].map((a) => { let w = 0; for (let v = 1.2; v < 9; v += 0.1) { const x = s.x - Math.sin(s.h) * a + rx * v, z = s.z - Math.cos(s.h) * a + rz * v; if (onIsland(islands.get(keyOf(x, z)) ?? [], x, z)) w += 0.1; } return w; }).sort((a, b) => a - b);
    widths.push({ name: s.name, x: s.x, z: s.z, w: (across[1] + across[2]) / 2 });
  }
  if (road + gauge) wrongPeople++;
  if (road + gauge || pole === 'vozovka' || pole === 'průjezd') bad.push({ s, pole, road, gauge });
}
console.log(`nástupišť (${mode}) ${n}; označník:`, poles, '; místa čekání:', people);
console.log(`nástupišť, kde někdo čeká ve vozovce nebo v průjezdu: ${wrongPeople}; označník ve vozovce nebo v průjezdu: ${bad.filter((b) => b.pole === 'vozovka' || b.pole === 'průjezd').length}`);
console.log(`nástupišť s ostrůvkem, na kterém se čeká: ${onIsle}`);
widths.sort((a, b) => a.w - b.w);
console.log('šířka ostrůvků (m):', widths.map((q) => `${q.name} ${q.w.toFixed(1)} (${q.x.toFixed(0)}, ${q.z.toFixed(0)})`).join('; '));
bad.sort((a, b) => b.road + b.gauge - a.road - a.gauge);
for (const { s, pole, road, gauge } of bad.slice(0, +arg('top', '20'))) { const g = toLatLon(s.x, s.z); console.log(`${s.name} ${g.map((v: number) => v.toFixed(5)).join(', ')} (${s.x.toFixed(0)}, ${s.z.toFixed(0)}): označník ${pole}, ve vozovce ${road}/12, v průjezdu ${gauge}/12`); }
