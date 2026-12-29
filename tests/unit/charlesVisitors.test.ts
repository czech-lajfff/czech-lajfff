import { expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { CrossingIndex, crossingTiles } from '../../src/roads/crossings';
import { prepareSignals } from '../../src/roads/signals';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { pedRig, quietRoads } from './support/pedRig';
import { outOfView } from '../../src/people/wardrobe';
import { bridgeApproach, visitorSection, visitorTarget } from '../../src/city/charlesVisitors';

it.each([
  { direction: -1 as const, far: { x: -920, z: 66 }, near: { x: -980, z: 47 }, gate: { x: -1013, z: 36 }, ahead: { x: -1060, z: 26 } },
  { direction: 1 as const, far: { x: -650, z: 127 }, near: { x: -585, z: 140 }, gate: { x: -555, z: 146 }, ahead: { x: -485, z: 160 } },
])('předání míst u brány ve směru $direction', ({ direction, far, near, gate, ahead }) => {
  expect(bridgeApproach(far, direction)).toBeNull();
  const outgoing = bridgeApproach(near, direction);
  expect(outgoing?.outgoing).toBe(true);
  expect(outgoing?.progress).toBeGreaterThan(0.5);
  expect(outgoing?.band(ahead)).toBeGreaterThanOrEqual(0);
  expect(outgoing?.band(far)).toBe(-1);
  expect(bridgeApproach(gate, direction)?.progress).toBe(1);
  const reverse = direction === 1 ? -1 : 1;
  const incoming = bridgeApproach(ahead, reverse);
  expect(incoming?.outgoing).toBe(false);
  expect(incoming?.band(near)).toBeGreaterThanOrEqual(0);
  expect(incoming?.band({ x: far.x, z: far.z + 60 })).toBe(-1);
});

it('mezi úseky před hráčem patří i cesta po mostě k východu z brány', () => {
  const approach = bridgeApproach({ x: -940, z: 61 }, -1);
  expect(approach?.outgoing).toBe(true);
  expect(approach?.band({ x: -985, z: 45 })).toBe(0);
  expect(approach?.band({ x: -1030, z: 31 })).toBe(2);
});

it('letní špička, přechodná období, noc, déšť a advent', () => {
  const count = (m: number, h = 14, rain = 0) => visitorTarget(-775, 101, m, h, 0.7, rain);
  expect(count(6)).toBe(77);
  expect(visitorTarget(-775, 101, 6, 14, 1, 0)).toBe(100);
  expect(count(4)).toBe(40);
  expect(count(10)).toBe(40);
  expect([count(1), count(12), count(6, 23), count(6, 14, 0.8)]).toEqual([0, 0, 0, 0]);
  expect(visitorTarget(-1100, 16, 6, 14, 1, 0)).toBe(0);
  for (const [x, z] of [[-964, 52], [-1013, 36], [-557, 146], [-34, 62], [-520, 154], [-410, 158], [-1250, -30]]) expect(visitorTarget(x, z, 6, 14, 1, 0)).toBe(0);
});

it.each([[-930, 63, -970.6, 51.6], [-640, 129, -590, 139]])(
  'hráč na x %i nesmí přitáhnout návštěvníky až k věži', (x, z, px, pz) => {
    expect(visitorTarget(x, z, 6, 14, 0.7, 0)).toBe(77);
    expect(Math.hypot(px - x, pz - z)).toBeLessThan(100);
    expect(visitorSection(px, pz)).toBe(false);
    // Jediná dostupná cesta je u brány. Zůstane na ní stejné losování jako bez doplňování.
    const positions = (quality: 'medium' | 'low') => {
      const { ctx, peds } = pedRig(x, z, { hour: 14 });
      Object.assign(ctx.settings, { quality });
      peds.density = 0.7;
      peds.densityLimit = 12;
      peds.addChunk('brána', [{ id: 1, name: 'Karlův most', t: 'pedestrian', bridge: 1, w: 10,
        p: new Float32Array([px - 10, pz - 2, px + 10, pz + 2]) }], []);
      for (let i = 0; i < 40 && !peds.prepareArrival(); i++) { /* další dávka */ }
      expect(peds.count).toBeGreaterThan(0);
      return peds.list.map(q => [q.x, q.z, q.dir]);
    };
    expect(positions('medium')).toEqual(positions('low'));
  });

function centre(x: number, z: number, seed = 77, month = 6) {
  const graph = new RoadGraph(readRoads('public/data/roads.bin')), signals = prepareSignals(graph.d);
  const { ctx, peds, inner } = pedRig(x, z, { hour: 14, seed });
  Object.assign(ctx.time.today, { m: month });
  Object.assign(ctx, { outdoors: true });
  const crossings = new CrossingIndex(graph, signals.carDegree, signals.stops, crossingTiles(graph.d));
  peds.setRoads(quietRoads(graph, crossings, () => inner.now));
  for (const x of [-3, -2, -1]) for (const z of [-1, 0]) {
    const tile = decodeTile(readFileSync(`public/data/world/t_${x}_${z}.bin`));
    crossings.ensureTile(`${x},${z}`);
    peds.addChunk(`${x},${z}`, tile.roads, tile.areas);
  }
  peds.densityLimit = 126;
  peds.density = 0.7;
  for (let i = 0; i < 80; i++) {
    const clock = vi.spyOn(performance, 'now').mockReturnValue(0);
    try { if (peds.prepareArrival()) break; } finally { clock.mockRestore(); }
  }
  return { ctx, peds };
}

function walkMinute(ctx: ReturnType<typeof centre>['ctx'], peds: ReturnType<typeof centre>['peds']) {
  const { x, z } = ctx.player.pos;
  for (let i = 0; i < 600; i++) {
    const previous = peds.list;
    peds.update(0.1);
    if (previous === peds.list) continue;
    const unseen = outOfView(ctx.camera, 0.4);
    for (const q of peds.list) {
      if (!previous.includes(q) && Math.hypot(q.x - x, q.z - z) < 40) expect(unseen(q.x, q.y, q.z)).toBe(true);
    }
  }
}

it('rozložení na mostě po minutě se třemi semínky', () => {
  const median = (a: number[]) => a.sort((a, b) => a - b)[1];
  const x = -775, z = 101;
  for (const month of [6, 4]) {
    const samples = [77, 134, 215].map(seed => {
      const { ctx, peds } = centre(x, z, seed, month);
      ctx.camera.lookAt(x - 20, 2, z - 4);
      walkMinute(ctx, peds);
      const near = peds.list.filter(q => Math.hypot(q.x - x, q.z - z) <= 100);
      const route = peds.list.filter(q => q.path.src.road?.name === 'Karlův most');
      const bins = Array(10).fill(0);
      for (const q of route) {
        const t = 100 + (q.x - x) * 0.98 + (q.z - z) * 0.2;
        if (t >= 0 && t < 200) bins[Math.floor(t / 20)]++;
      }
      const hidden = outOfView(ctx.camera, 0.4);
      const visible = route.filter(q => Math.hypot(q.x - x, q.z - z) < 40 && !hidden(q.x, q.y, q.z)).length;
      return { bins, visible, count: near.length };
    });
    const count = median(samples.map(s => s.count));
    expect(median(samples.map(s => s.visible))).toBeGreaterThanOrEqual(8);
    if (month === 4) {
      expect(count).toBeGreaterThanOrEqual(38);
      expect(count).toBeLessThanOrEqual(55);
      continue;
    }
    const bins = Array.from({ length: 10 }, (_, i) => median(samples.map(s => s.bins[i])));
    expect(Math.min(...bins)).toBeGreaterThanOrEqual(bins.reduce((sum, n) => sum + n, 0) / 20);
    expect(count).toBeGreaterThanOrEqual(70);
    expect(count).toBeLessThanOrEqual(85);
  }
}, 20000);

it('po přesunu z mostu do Mostecké nepřibývají lidé před kamerou', () => {
  const { ctx, peds } = centre(-775, 101);
  ctx.player.pos.set(-1109, 0, 13);
  ctx.camera.position.set(-1109, 2, 13);
  ctx.camera.lookAt(-1050, 2, 28);
  let ready = false;
  for (let i = 0; i < 80 && !ready; i++) ready = peds.prepareArrival();
  expect(ready).toBe(true);
  expect(peds.list.some(q => q.path.src.road?.name === 'Mostecká')).toBe(true);
  walkMinute(ctx, peds);
});

it('směr se změní i po několika pomalých krocích', () => {
  const { ctx, peds } = centre(-980, 47);
  const state = peds as unknown as { spawnTick(arriving?: boolean): number; bridgeDirection?: number };
  ctx.player.mode = 'foot';
  state.spawnTick();
  ctx.player.pos.x -= 2;
  state.spawnTick();
  expect(state.bridgeDirection).toBe(-1);
  for (let i = 0; i < 4; i++) {
    ctx.player.pos.x += 0.9;
    state.spawnTick();
  }
  expect(state.bridgeDirection).toBe(1);
  ctx.player.pos.x += 30;
  state.spawnTick();
  expect(state.bridgeDirection).toBeUndefined();
});

it('předání míst odmítne i prvního chodce na zablokované úzké cestě', () => {
  const { ctx, peds } = centre(-950, 56);
  const state = peds as unknown as { spawnTick(): number };
  ctx.player.mode = 'foot';
  state.spawnTick();
  ctx.collision.inside = x => x < -1013;
  const existing = new Set(peds.list);
  for (let i = 0; i < 10; i++) {
    ctx.player.pos.x -= 2;
    ctx.camera.position.copy(ctx.player.pos).y += 2;
    ctx.camera.lookAt(-900, 2, 70);
    state.spawnTick();
  }
  expect(peds.list.some(q => !existing.has(q) && q.path.src.road?.name === 'Mostecká')).toBe(false);
});

it.each([false, true])('skupina u cíle odchází společně mimo záběr (člena drží mise: %s)', mission => {
  const { ctx, peds } = centre(-1040, 29);
  const leader = peds.list.find(q => q.group?.members[0] === q)!;
  expect(leader).toBeDefined();
  const party = [...leader.group!.members];
  ctx.player.pos.set(leader.x + 17, leader.y, leader.z);
  ctx.camera.position.copy(ctx.player.pos).y += 1.65;
  ctx.camera.lookAt(leader.x, leader.y + 1, leader.z);
  leader.travelGoal = { x: leader.x, z: leader.z };
  peds.update(0.05);
  expect(leader.travelGoal).toBeUndefined();
  expect(party.every(q => q.travelDone && peds.list.includes(q))).toBe(true);

  ctx.camera.lookAt(leader.x + 40, leader.y + 1, leader.z);
  if (mission) {
    const member = party[1];
    member.missionHold = true;
    peds.update(0.05);
    expect(party.every(q => peds.list.includes(q))).toBe(true);
    member.missionHold = false;
  }
  peds.update(0.05);
  expect(party.some(q => peds.list.includes(q))).toBe(false);
});

it('před bránou se místa z mostu předají chodcům v Mostecké', () => {
  const { ctx, peds } = centre(-900, 72);
  ctx.player.mode = 'foot';
  // Vchod do ulice může věž zakrýt dřív, než k ní hráč dojde.
  ctx.collision.rayDistance = (x, z, tx, tz) => x > -1013 && tx < -1013 ? 5 : Math.hypot(tx - x, tz - z);
  const inStreet = () => peds.list.filter(q => q.path.src.road?.name === 'Mostecká').length;
  const before = inStreet();
  for (let i = 0; i <= 420; i++) {
    const x = -900 - i * 0.235, z = 72 - i * 0.071;
    ctx.player.pos.set(x, 0, z);
    ctx.camera.position.set(x, 2, z);
    ctx.camera.lookAt(x - 20, 2, z - 6);
    const previous = new Set(peds.list);
    peds.update(0.1);
    const hidden = outOfView(ctx.camera, 0.4);
    const current = new Set(peds.list);
    for (const q of peds.list) {
      if (!previous.has(q) && Math.hypot(q.x - x, q.z - z) < 40) expect(hidden(q.x, q.y, q.z)).toBe(true);
    }
    for (const q of previous) {
      if (!current.has(q) && Math.hypot(q.x - x, q.z - z) < 40) expect(hidden(q.x, q.y, q.z)).toBe(true);
    }
    expect(peds.count).toBeLessThanOrEqual(peds.densityLimit);
  }
  expect(inStreet()).toBeGreaterThan(before + 6);
});

it('cesta přes celý most oběma směry', () => {
  const { ctx, peds } = centre(-555, 146);
  const counts = [];
  let visibleChanges = 0;
  for (let k = 0; k < 2; k++) for (let i = 0; i <= 2300; i++) {
    const x = k ? -1015 + i / 5 : -555 - i / 5, z = 83 + (x + 866) * (x < -866 ? 0.32 : 0.204);
    ctx.player.pos.set(x, 0, z);
    ctx.camera.position.set(x, 2, z);
    ctx.camera.lookAt(x + (k ? 10 : -10), 2, z + (k ? 2 : -2));
    const previous = peds.list;
    peds.update(0.1);
    if (previous.length !== peds.list.length || previous.at(-1) !== peds.list.at(-1)) {
      const unseen = outOfView(ctx.camera, 0.4);
      for (const [a, b] of [[previous, peds.list], [peds.list, previous]]) {
        for (const q of a) if (!b.includes(q) && Math.hypot(q.x - x, q.z - z) < 40 && !unseen(q.x, q.y, q.z)) visibleChanges++;
      }
    }
    if (i % 200 === 0 && x >= -933 && x <= -636) counts.push(peds.list.filter(p => Math.hypot(p.x - x, p.z - z) <= 100).length);
  }
  expect(counts.reduce((sum, n) => sum + n, 0) / counts.length).toBeGreaterThanOrEqual(60);
  expect(visibleChanges).toBe(0);
  expect(Math.min(...counts)).toBeGreaterThanOrEqual(50);
}, 30000);
