// Semafory a značky u ulice zvednuté nad náplavku stojí na ní a mimo vozovku; skutečná data s mostovkami (#1408).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile, tileFile, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import type { TransitData } from '../../src/data/types';
import { EDGE } from '../../src/data/roadCodec.mjs';
import { CrossingIndex } from '../../src/roads/crossings';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { kerbToKerb } from '../../src/data/parizskaParking.mjs';
import { prepareSignals } from '../../src/roads/signals';
import { edgeDist, onBridge, placeSigns, roadSignHeight, signalPole, signFit, type SignFit } from '../../src/roads/signs';
import { RoadIndex } from '../../src/roads/workerRoads';
import { TramClearance } from '../../src/transit/tramClearance';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { raisedOf } from '../../src/world/raisedRoads';
import { RiverMask } from '../../src/world/river';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { readRoads } from '../../tools/lib/road-files.mjs';

const DIR = 'public/data/world/', TILES = process.env.TILES?.split(' ').map((k) => k.split(',').map(Number)) ?? [[-2, 3], [-1, -2]];
const base = decodeBase(unpackWorldSync(readFileSync(`${DIR}base.bin`))), grid = decodeTerrain(readFileSync('public/data/terrain.bin'));
fitStartTerrain(grid, base); levelStreetGround(grid);
const terrain = new Terrain(grid, base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1), collision = new Collision(terrain, new Bridges(base, terrain));
const roads = readRoads(), g = new RoadGraph(roads), d = g.d, signals = prepareSignals(d), index = new RoadIndex(roads), shapes = (JSON.parse(readFileSync('public/data/transit.json', 'utf8')) as TransitData).routes.filter((r) => r.mode === 'tram').flatMap((r) => r.variants.map((v) => v.shape)), tram = new TramClearance(shapes);
const read = (x: number, z: number) => decodeTile(readFileSync(DIR + tileFile(x, z)));
for (const [x, z] of TILES) {
  const around = [-1, 0, 1].flatMap((i) => [-1, 0, 1].flatMap((j) => i || j ? read(x + i, z + j).rails : [])), t = read(x, z);
  tram.addTile(`${x},${z}`, [...t.rails, ...around]);
  collision.setRaisedRoads(`${x},${z}`, raisedOf(index.build(t, grid, undefined, around)), { minX: x * 500, minZ: z * 500, maxX: x * 500 + 500, maxZ: z * 500 + 500 });
}
/** vzdálenost od kraje nejbližší vozovky (m) */
const clearance = (x: number, z: number) => Math.min(...g.edgesNear(x, z, 12, (e) => (d.edges.flags[e] & (EDGE.CAR_F | EDGE.CAR_B)) !== 0 && d.edges.a[e] !== d.edges.b[e]).map((e) => edgeDist(d, e, x, z) - kerbToKerb(d.ways.id[d.edges.way[e]], d.ways.w[d.edges.way[e]]) / 2));
const here = (x: number, z: number) => TILES.some(([a, b]) => Math.floor(x / 500) === a && Math.floor(z / 500) === b);

describe('sloupky u zvednuté ulice', () => {
  const plain = signFit(g, tram), fit = signFit(g, tram, undefined, collision), moved: string[] = [], wrong: string[] = [];
  const watch: SignFit = (x, z, ox, oz, r, bridge) => {
    const q = fit(x, z, ox, oz, r, bridge), p = here(x, z) ? plain(x, z, ox, oz, r, bridge) : null;
    if (!p || q && q.x === p.x && q.z === p.z) return q;
    const ix = p.x - ox * 3, iz = p.z - oz * 3, street = collision.standAt(ix, iz), was = collision.topAt(p.x, p.z), at = `${r === 0.25 ? 'semafor' : r === 0.2 ? 'semafor pro chodce' : 'značka'} ${p.x.toFixed(1)};${p.z.toFixed(1)}`;
    moved.push(q ? `${at} ${was.toFixed(1)} → ${q.x.toFixed(1)};${q.z.toFixed(1)} ${collision.topAt(q.x, q.z).toFixed(1)}, vůle ${clearance(q.x, q.z).toFixed(2)}` : `${at} ${was.toFixed(1)} vynechán, ulice ${street.toFixed(1)}`);
    if (was > street - 1) wrong.push(`${at} stál dobře`);
    if (q && (clearance(q.x, q.z) < 0.199 || collision.topAt(q.x, q.z) < street - 1 || tram.blocked(q.x, q.z, r, bridge))) wrong.push(`${at} nové místo je špatné`);
    return q;
  };

  it('posunou se jen ty, které stály pod ulicí, a nové místo je na ní mimo vozovku', () => {
    const crossings = new CrossingIndex(g, signals.carDegree, signals.stops), nodes = [...d.nodes.x.keys()].filter((n) => here(d.nodes.x[n], d.nodes.z[n]));
    for (const [x, z] of TILES) crossings.ensureTile(`${x},${z}`);
    const poles = signals.stops.filter((s) => here(s.x, s.z)).map((s) => signalPole(s, watch, onBridge(d, s.edge)));
    placeSigns(g, nodes, crossings.list, () => false, watch);
    if (process.env.TILES) console.log(moved.join('\n'));
    expect(wrong).toEqual([]);
    // semafor u Palackého náměstí stál na náplavce šest metrů pod ulicí
    if (!process.env.TILES) { const p = poles.find((q) => q && Math.hypot(q.x + 540.6, q.z - 1602.7) < 9); expect(p).toBeDefined(); expect(collision.topAt(p!.x, p!.z)).toBeGreaterThan(12); expect(moved.length).toBeGreaterThan(0); }
  });

  it('umístí STOP na rampu Hlávkova mostu a nad chodník pod ní', () => {
    // OSM uzel 237603767 má souřadnice v metrech zaokrouhlené v silničním grafu.
    const node = d.nodes.x.findIndex((x, n) => Math.hypot(x - 1120.8, d.nodes.z[n] + 1110.6) < 0.05);
    expect(node).toBeGreaterThanOrEqual(0);
    const stop = placeSigns(g, [node], [], () => false).find(s => s.kind === 'stop')!;
    expect(d.ways.id[d.edges.way[stop.road!.edge]]).toBe(40706225);
    const ground = collision.standAt(stop.x, stop.z);
    expect(ground).toBeLessThan(0);
    expect(roadSignHeight(d, stop.road!, stop, collision, ground)).toBeCloseTo(7.35);
  });
});
