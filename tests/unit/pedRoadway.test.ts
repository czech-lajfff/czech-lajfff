// Chodci a vozovka na skutečných datech: odvozené chodníky nevedou pruhy, po kterých jezdí auta.
import { expect, it } from 'vitest';
import { EDGE, ROAD_CLASSES, WAY } from '../../src/data/roadCodec.mjs';
import { CrossingIndex, crossingTiles } from '../../src/roads/crossings';
import { isPalackehoSidewalk } from '../../src/world/palackehoWalks';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { prepareSignals } from '../../src/roads/signals';
import { tileKey } from '../../src/data/worldCodec.mjs';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { quietRoads } from './support/pedRig';
import { walkers } from './support/pedWorld';

const graph = new RoadGraph(readRoads('public/data/roads.bin')), d = graph.d, signals = prepareSignals(d);

/** Trasy kolem místa: metry po mostech a metry, na kterých je osa trasy v jízdním pruhu (mimo přechody). */
async function measure(x: number, z: number, r: number) {
  const { peds, sources } = await walkers(x, z);
  const crossings = new CrossingIndex(graph, signals.carDegree, signals.stops, crossingTiles(d));
  for (const dx of [-1, 0, 1]) for (const dz of [-1, 0, 1]) crossings.ensureTile(tileKey(Math.floor(x / 500) + dx, Math.floor(z / 500) + dz));
  (peds as unknown as { setRoads(r: unknown): void }).setRoads(quietRoads(graph, crossings, () => 0));
  const found = { bridge: 0, road: 0, service: 0, links: 0, curbed: 0 }, linked = new Set<string>();
  for (const source of sources) {
    const road = source.road as { id: number; t?: string } | undefined;
    if (!road || road.t === 'crossing') continue;
    for (const path of peds.build(source) as (ReturnType<typeof peds.build>[number] & { bridge?: boolean; curb?: number; xs: { c: { x: number; z: number }; k: number }[] })[]) {
      for (const l of path.xs) if (Math.hypot(l.c.x - x, l.c.z - z) <= r) {
        linked.add(`${l.c.x.toFixed(1)},${l.c.z.toFixed(1)},${l.k}`);
        if (path.side && path.curb !== undefined) found.curbed++;
      }
      let run = 0;
      const flush = () => { if (run >= 7) found.service += run; run = 0; };
      for (let u = 0; u <= path.len; u += 1) {
        const q = peds.sample(path, u);
        if (Math.hypot(q.x - x, q.z - z) > r) { flush(); continue; }
        if (path.bridge) found.bridge++;
        if (crossings.near(q.x, q.z, 5).some((c) => Math.hypot(c.x - q.x, c.z - q.z) < 4.5)) { flush(); continue; }
        const lane = (ai: boolean) => graph.edgesNear(q.x, q.z, 16, (e) => (d.edges.flags[e] & (EDGE.CAR_F | EDGE.CAR_B)) !== 0 && !d.tunnels?.has(e)).some((e) => {
          const w = d.edges.way[e];
          if (((d.edges.flags[e] & EDGE.BRIDGE) !== 0) !== !!path.bridge || !!(d.ways.flags[w] & WAY.AI) !== ai || (!ai && d.ways.id[w] === road.id)) return false;
          if (ROAD_CLASSES[d.ways.cls[w]] === 'living_street' || isPalackehoSidewalk(road.id, d.ways.id[w])) return false;
          let dist = Infinity;
          graph.forEachSeg(e, (ax, az, bx, bz) => {
            const ex = bx - ax, ez = bz - az, t = Math.max(0, Math.min(1, ((q.x - ax) * ex + (q.z - az) * ez) / (ex * ex + ez * ez || 1)));
            dist = Math.min(dist, Math.hypot(ax + ex * t - q.x, az + ez * t - q.z));
          });
          return d.ways.w[w] / 2 - dist > 0.5;
        });
        if (lane(true)) found.road++;
        if (path.side && !path.bridge && lane(false)) run++; else flush();
      }
      flush();
    }
  }
  found.links = linked.size;
  return found;
}

// `links`: napojené konce přechodů v okruhu, stejný počet jako před posunem a řezy tras; `near`: z nich na trasách omezených obrubníkem
it.each([
  ['Libeňský most', 2750, -1765, 260, 1300, 9, 0],
  ['Palackého most', -670, 1630, 220, 800, 25, 1],
  ['Wilsonova', 1150, -20, 300, 450, 42, 1],
  ['Mrázovka', -1665, 1810, 120, 0, 17, 1],
])('%s: chodníky nevedou vozovkou a přechody zůstanou napojené', async (_name, x, z, r, least, links, near) => {
  const found = await measure(x, z, r);
  expect(found.road).toBeLessThanOrEqual(10);
  expect(found.service).toBe(0);
  expect(found.bridge).toBeGreaterThanOrEqual(least);
  expect(found.links).toBeGreaterThanOrEqual(links);
  expect(found.curbed).toBeGreaterThanOrEqual(near);
}, 180_000);
