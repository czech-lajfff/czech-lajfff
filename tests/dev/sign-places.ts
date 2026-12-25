// Dopravní značky celé sítě proti půdorysům domů bez prohlížeče: kolik jich stálo v podloubí nebo pod domem a co s nimi
// udělá pravidlo ze `signFit`. Použití: npx vite-node tests/dev/sign-places.ts [--vypis]
import { existsSync, readFileSync } from 'node:fs';
import type { BuildingRec } from '../../src/data/types';
import { decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { CrossingIndex } from '../../src/roads/crossings';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { prepareTraffic } from '../../src/roads/roadsPrep';
import { crossingStops } from '../../src/roads/signals';
import { placeSigns, signFit, type SignFit, type SignPlace } from '../../src/roads/signs';
import { TramClearance } from '../../src/transit/tramClearance';
import { mergeTransitData } from '../../src/transit/transitData';
import { arcadesForBuildings } from '../../src/world/arcades';
import { pointInRing } from '../../src/core/util';
import { readRoads } from '../../tools/lib/road-files.mjs';

const read = (f: string) => JSON.parse(readFileSync(`public/data/${f}`, 'utf8')), CELL = 32;
const grid = new Map<string, Set<BuildingRec>>(), arcaded = new Set<BuildingRec>(), keys: string[] = [];
for (const [tx, tz] of read('world/index.json').list as [number, number][]) {
  const f = `public/data/world/${tileFile(tx, tz)}`;
  if (!existsSync(f)) continue;
  const t = decodeTile(readFileSync(f));
  keys.push(`${tx},${tz}`);
  arcadesForBuildings(t.buildings, t.roads.filter((r) => r.arc).map((r) => ({ p: r.p, w: r.w }))).forEach((a, i) => { if (a.length) arcaded.add(t.buildings[i]); });
  for (const b of t.buildings) {
    if ((b.minH ?? 0) > 4.7) continue;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < b.p.length; i += 2) { x0 = Math.min(x0, b.p[i]); x1 = Math.max(x1, b.p[i]); z0 = Math.min(z0, b.p[i + 1]); z1 = Math.max(z1, b.p[i + 1]); }
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
      const k = `${i},${j}`, a = grid.get(k); if (a) a.add(b); else grid.set(k, new Set([b]));
    }
  }
}
const house = (x: number, z: number): BuildingRec | null => {
  for (const b of grid.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`) ?? []) if (pointInRing(x, z, b.p) && !b.holes?.some((h) => pointInRing(x, z, h))) return b;
  return null;
};
const g = new RoadGraph(readRoads('public/data/roads.bin')), prep = prepareTraffic(g.d), lit = new Set(prep.stops.map((s) => s.node));
const crossings = new CrossingIndex(g, prep.carDegree, crossingStops(prep), prep.crossingTiles);
const transit = mergeTransitData(read('transit.json'), read('transit-osm.json'));
const tram = new TramClearance(transit.routes.filter((r) => r.mode === 'tram').flatMap((r) => r.variants.map((v) => v.shape)));
for (const k of keys) crossings.ensureTile(k);
const all = crossings.near(0, 0, 1e5), nodes = Array.from({ length: g.nodeCount }, (_, i) => i);
const place = (fit: SignFit) => placeSigns(g, nodes, all, (n) => lit.has(n), fit);
const before = place(signFit(g, tram)), after = place(signFit(g, tram, (x, z) => !!house(x, z)));
const kinds = (list: SignPlace[]) => { const n: Record<string, number> = {}; for (const s of list) n[s.kind] = (n[s.kind] ?? 0) + 1; return JSON.stringify(n); };
const bad = before.filter((s) => house(s.x, s.z)), under = bad.filter((s) => arcaded.has(house(s.x, s.z)!));
const kept = (s: SignPlace) => after.some((o) => o.kind === s.kind && Math.cos(o.h - s.h) > 0.99 && Math.hypot(o.x - s.x, o.z - s.z) < 0.4);
console.log(`značek ${before.length} → ${after.length}, pod domem ${bad.length} ${kinds(bad)} → ${after.filter((s) => house(s.x, s.z)).length}`);
console.log(`u domů s podloubím ${under.length}: před sloupy ${under.filter(kept).length}, vynecháno ${under.filter((s) => !kept(s)).length}; ostatní domy: před dům ${bad.filter((s) => !under.includes(s) && kept(s)).length}, vynecháno ${bad.filter((s) => !under.includes(s) && !kept(s)).length}`);
console.log(`posunuto celkem ${before.filter((s) => !after.some((o) => o.x === s.x && o.z === s.z) && kept(s)).length} (i tabule, které zasahovaly do zdi)`);
if (process.argv.includes('--vypis')) for (const s of under) console.log(s.kind, s.x.toFixed(1), s.z.toFixed(1), kept(s) ? 'posunuta' : 'vynechána');
