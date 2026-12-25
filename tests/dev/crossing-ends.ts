// Přechody bez prohlížeče: o kolik cesta přechodu z OSM přesahuje vozovku a kde po zkrácení zebra leží (`crossingSpan.ts`).
// Použití: npx vite-node tests/dev/crossing-ends.ts [id cesty …] (0 = vypsat zebry kratší než 2,5 m)
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { TileData } from '../../src/data/types';
import { decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { crossingSpan, endsOnWalk, type Lane } from '../../src/roads/crossingSpan';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { ROAD_CLASSES } from '../../src/data/roadCodec.mjs';

const world = 'public/data/world', ids = new Set(process.argv.slice(2).map(Number));
const graph = readRoads('public/data/roads.bin') as { ways: { id: ArrayLike<number>; cls: ArrayLike<number> } };
const cls = new Map<number, string>();
for (let i = 0; i < graph.ways.id.length; i++) cls.set(graph.ways.id[i], ROAD_CLASSES[graph.ways.cls[i]]);
const CAR = /^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|service_minor|busway)(_link)?$/;
const len = (p: ArrayLike<number>) => { let s = 0; for (let k = 2; k < p.length; k += 2) s += Math.hypot(p[k] - p[k - 2], p[k + 1] - p[k - 1]); return s; };
const seen = new Map<number, number>();
let ways = 0, before = 0, after = 0, over1 = 0, over3 = 0, whole = 0, axis = 0, short = 0, ms = 0, slowest = 0;
const { list } = JSON.parse(readFileSync(`${world}/index.json`, 'utf8')) as { list: [number, number][] };
for (const [tx, tz] of list) {
  const f = path.join(world, tileFile(tx, tz));
  if (!existsSync(f)) continue;
  const t = decodeTile(readFileSync(f)) as TileData;
  const ground = t.roads.filter((r) => !r.bridge && !r.tunnel && r.p.length >= 4);
  const lanes: Lane[] = ground.filter((r) => CAR.test(cls.get(r.id) ?? r.t)).map((r) => ({ p: r.p, hw: r.w / 2 }));
  const walks = t.roads.filter((r) => !CAR.test(cls.get(r.id) ?? r.t));
  const t0 = performance.now();
  for (const r of ground) {
    if (cls.get(r.id) !== 'crossing') continue;
    const n = r.p.length, others = walks.filter((o) => o !== r).map((o) => o.p);
    const trim = [endsOnWalk(r.p[0], r.p[1], others), endsOnWalk(r.p[n - 2], r.p[n - 1], others)] as [boolean, boolean];
    const { zebra, walk } = crossingSpan(r.p, lanes, trim);
    const l = len(r.p), z = len(zebra);
    ways++; before += l; after += z;
    seen.set(r.id, (seen.get(r.id) ?? 0) + 1);
    if (l - z > 1) over1++;
    if (l - z > 3) over3++;
    if (!walk.length) whole++;
    if (trim[0] || trim[1]) axis++;
    if (z < 2.5 && l > 4) { short++; if (ids.has(0)) console.log(r.id, tx, tz, 'délka', l.toFixed(1), 'zebra', z.toFixed(1)); }
    if (ids.has(r.id)) console.log(r.id, `dlaždice ${tx},${tz}, délka ${l.toFixed(1)} m, zebra ${z.toFixed(1)} m od ${zebra[0].toFixed(1)},${zebra[1].toFixed(1)}`, walk.length ? '' : '(celá)');
  }
  const dt = performance.now() - t0; ms += dt; slowest = Math.max(slowest, dt);
}
console.log({ ways, before: Math.round(before), after: Math.round(after), over1, over3, whole, axis, short, duplicate: [...seen.values()].filter((n) => n > 1).length, ms: Math.round(ms), slowest: +slowest.toFixed(1) });
