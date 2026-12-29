import { preparedTest } from '../lib/preparedTest';
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { CrossingIndex, crossingTiles } from '../../src/roads/crossings';
import { prepareSignals } from '../../src/roads/signals';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { pedRig, quietRoads } from './support/pedRig';

function street() {
  const { ctx, peds } = pedRig(0, 0, { hour: 14 });
  Object.assign(ctx, { outdoors: true });
  ctx.camera.lookAt(0, 2, -60);
  peds.densityLimit = 28;
  peds.addChunk('0,0', Array.from({ length: 10 }, (_, id) => ({
    id, t: 'pedestrian' as const, w: 4, p: new Float32Array([-12, -45 - id * 4, 12, -45 - id * 4]),
  })), []);
  return { ctx, peds };
}

describe('chodci po příchodu', () => {
  it('naplní i ulici před kamerou po dávkách bez posunu hodin a dodrží strop', () => {
    const { peds } = street();
    let done = false;
    for (let i = 0; i < 50 && !done; i++) {
      const before = peds.count;
      done = peds.prepareArrival();
      expect(peds.count - before).toBeLessThanOrEqual(15);
    }
    expect(done).toBe(true);
    expect(peds.count).toBe(28);
    for (let i = 0; i < 1200; i++) peds.update(0.05);
    expect(peds.count).toBeLessThanOrEqual(28);
  });

  it('výprava z předchozího místa už v cíli nezabírá místa', () => {
    const { peds } = street();
    peds.tours.visible.length = 19;
    peds.tours.update = () => { peds.tours.visible.length = 0; };
    for (let i = 0; i < 50 && !peds.prepareArrival(); i++) { /* další dávka */ }
    expect(peds.list).toHaveLength(28);
  });

  it('jedna dávka bez volného místa neukončí přípravu, trvale obsazená ulice ji nezablokuje', () => {
    const { peds } = street();
    peds.occupied = () => true;
    expect(peds.prepareArrival()).toBe(false); // výběr cest
    expect(peds.prepareArrival()).toBe(false); // stavba
    expect(peds.prepareArrival()).toBe(false); // první neúspěšná dávka
    expect(peds.count).toBe(0);
    peds.occupied = null;
    expect(peds.prepareArrival()).toBe(false);
    expect(peds.count).toBeGreaterThan(0);
    peds.occupied = () => true;
    let done = false;
    for (let i = 0; i < 10 && !done; i++) done = peds.prepareArrival();
    expect(done).toBe(true);
    expect(peds.count).toBe(0);
  });

  it('po odkrytí nevzniknou v záběru, za zády mohou přijít', () => {
    const { ctx, peds } = street();
    for (let i = 0; i < 100; i++) peds.update(0.05);
    expect(peds.count).toBe(0);
    ctx.camera.lookAt(0, 2, 60);
    for (let i = 0; i < 100; i++) peds.update(0.05);
    expect(peds.count).toBeGreaterThan(0);
  });
});

preparedTest('u Můstku je do 100 m před odkrytím aspoň 80 % chodců oproti stavu za minutu', 5, function* () {
  const { ctx, peds, inner } = pedRig(246, 474, { hour: 14 });
  Object.assign(ctx, { outdoors: true });
  Object.assign(ctx.time.today, { d: 15, wd: 1 });
  ctx.camera.lookAt(302, 2, 529);
  const graph = new RoadGraph(readRoads('public/data/roads.bin'));
  const signals = prepareSignals(graph.d);
  const crossings = new CrossingIndex(graph, signals.carDegree, signals.stops, crossingTiles(graph.d));
  peds.setRoads(quietRoads(graph, crossings, () => inner.now));
  yield;
  for (const z of [0, 1]) {
    const tile = decodeTile(readFileSync(`public/data/world/t_0_${z}.bin`));
    crossings.ensureTile(`0,${z}`);
    peds.addChunk(`0,${z}`, tile.roads, tile.areas);
  }
  yield;
  peds.densityLimit = 126;
  const near = () => peds.list.filter(p => Math.hypot(p.x - 246, p.z - 474) <= 100).length;
  for (let i = 0; i < 80 && !peds.prepareArrival(); i++) { /* další dávka */ }
  const first = near();
  for (let i = 0; i < 600; i++) {
    if (i % 200 === 0) yield;
    peds.update(0.1);
  }
  expect(first).toBeGreaterThan(0);
  expect(first).toBeGreaterThanOrEqual(near() * 0.8);
});

it('na Karlově mostě zůstane po dvou minutách alespoň 90 % původní hustoty do 100 m', () => {
  const graph = new RoadGraph(readRoads('public/data/roads.bin')), signals = prepareSignals(graph.d);
  // Počty před přípravou příchodu při stejném semínku, čase a směru pohledu podél mostu.
  for (const [limit, previous] of [[126, 24], [180, 38]]) {
    const { ctx, peds, inner } = pedRig(-775, 101, { hour: 14 });
    Object.assign(ctx, { outdoors: true });
    Object.assign(ctx.time.today, { d: 15, wd: 1 });
    ctx.camera.lookAt(-795, 2, 97);
    const crossings = new CrossingIndex(graph, signals.carDegree, signals.stops, crossingTiles(graph.d));
    peds.setRoads(quietRoads(graph, crossings, () => inner.now));
    for (const z of [-1, 0]) {
      const tile = decodeTile(readFileSync(`public/data/world/t_-2_${z}.bin`));
      crossings.ensureTile(`-2,${z}`);
      peds.addChunk(`-2,${z}`, tile.roads, tile.areas);
    }
    peds.densityLimit = limit;
    peds.density = limit / 180;
    const near = () => peds.list.filter(p => Math.hypot(p.x + 775, p.z - 101) <= 100).length;
    for (let i = 0; i < 80 && !peds.prepareArrival(); i++) { /* další dávka */ }
    expect(near()).toBeGreaterThan(0);
    for (let i = 0; i < 1200; i++) peds.update(0.1);
    expect(near()).toBeGreaterThanOrEqual(previous * 0.9);
    expect(peds.count).toBeLessThanOrEqual(limit);
  }
}, 30000);

it('nové podoby se chystají po snímcích a lidé se zapíšou, až je mají všichni', () => {
  const { peds } = street();
  let clock = 0, prepared = 0, writes = 0;
  const written: number[] = [];
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
  peds.view.people.prepareLook = () => { prepared++; clock += 2; };
  peds.view.write = (list) => { writes++; written.push(prepared, list.length); };
  let done = false, steps = 0, most = 0;
  for (; steps < 200 && !done; steps++) {
    const before = prepared;
    done = peds.prepareArrival();
    most = Math.max(most, prepared - before);
  }
  vi.restoreAllMocks();
  expect(done).toBe(true);
  expect(peds.count).toBe(28);
  // za krok nejvýš dvě podoby po 2 ms v rozpočtu 3 ms
  expect(most).toBe(2);
  expect(prepared).toBeGreaterThanOrEqual(28);
  // při posledním zápisu mají podobu všichni
  expect(writes).toBeGreaterThan(0);
  expect(written.at(-2)).toBeGreaterThanOrEqual(written.at(-1)!);
});

it('po přesunu jinam se nedokončená dávka zahodí a příprava začne na novém místě', () => {
  const { ctx, peds } = street();
  let clock = 0, writes = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
  peds.view.people.prepareLook = () => { clock += 2; };
  peds.view.write = () => { writes++; };
  for (let i = 0; i < 4; i++) peds.prepareArrival();
  expect(writes, 'dávka je rozdělaná').toBe(0);
  ctx.player.pos.x += 500;
  // nové místo nemá ulice: příprava je hotová hned a nikoho z opuštěného místa nezapisuje
  expect(peds.prepareArrival()).toBe(true);
  expect(peds.count).toBe(0);
  vi.restoreAllMocks();
  expect(writes, 'stará dávka se nezapsala').toBe(0);
});
