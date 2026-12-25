// Rozestupy lidí u přechodů: volné místo, pruhy na zebře a skutečné křižovatky z roads.bin a dlaždic mapy.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { freeShift, LANES, pickLane, STAND_GAP } from '../../src/city/pedSpacing';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { toLocal } from '../../src/geo/proj';
import { convexHull, CrossingIndex, insideHull } from '../../src/roads/crossings';
import type { SignalStop } from '../../src/roads/signals';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { Traffic } from '../../src/roads/Traffic';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { pedRig, quietRoads } from './support/pedRig';

describe('volné místo a pruh', () => {
  const free = () => true;
  it('kdo přijde druhý, postaví se vedle; bez místa nečeká', () => {
    const shifts = [{ x: 0, z: 0 }, { x: 0.3, z: 0 }, { x: 0.7, z: 0 }];
    expect(freeShift([{ x: 0, z: 0 }], shifts, [], free)).toBe(shifts[0]);
    expect(freeShift([{ x: 0, z: 0 }], shifts, [{ x: 0, z: 0 }], free)).toBe(shifts[2]);
    expect(freeShift([{ x: 0, z: 0 }], shifts, [{ x: 0.35, z: 0 }], free)).toBeNull();
    expect(freeShift([{ x: 0, z: 0 }, { x: 0.72, z: 0 }], shifts, [{ x: 1.4, z: 0 }], free)).toBe(shifts[0]);
    expect(freeShift([{ x: 0, z: 0 }, { x: 0.72, z: 0 }], shifts, [{ x: 0.1, z: 0 }], free)).toBe(shifts[2]);
    expect(freeShift([{ x: 0, z: 0 }], shifts, [], (x) => x > 0.5)).toBe(shifts[2]);
  });
  it('čtyři lidé jdou čtyřmi pruhy a dvojice dostane dva vedle sebe', () => {
    const used: number[] = [];
    for (let i = 0; i < 4; i++) used.push(pickLane(used));
    expect([...used].sort()).toEqual([...LANES].sort());
    expect(pickLane([0.36, 1.08], [0, 0.72])).toBe(-1.08);
    expect(Math.abs(pickLane([], [0, 0.72]) + 0.72)).toBeLessThan(1.2);
  });
});

describe('skutečné křižovatky', () => {
  const graph = new RoadGraph(readRoads('public/data/roads.bin'));
  const PLACES = [['I. P. Pavlova', 50.0750, 14.4305, 4], ['Karlovo nám.', 50.0764, 14.4187, 4], ['Anděl', 50.0713, 14.4035, 0]] as const;
  it.each(PLACES)('%s: čekající stojí od sebe a v pruhu nejde nikdo v druhém', (_name, lat, lon, atOnce) => {
    const [x, z] = toLocal(lat, lon);
    const { peds, inner, ctx } = pedRig(x, z);
    const { carDegree, stops } = signals(ctx);
    const crossings = new CrossingIndex(graph, carDegree, stops);
    const tx = Math.floor(x / 500), tz = Math.floor(z / 500);
    peds.setRoads(quietRoads(graph, crossings, () => inner.now));
    for (let i = tx - 1; i <= tx + 1; i++) for (let j = tz - 1; j <= tz + 1; j++) {
      const file = readFileSync(`public/data/world/t_${i}_${j}.bin`), tile = decodeTile(file);
      crossings.ensureTile(`${i},${j}`);
      peds.addChunk(`${i},${j}`, tile.roads, tile.areas);
    }
    let waiting = Infinity, walking = Infinity, most = 0;
    for (let i = 0; i < 150 * 20; i++) {
      peds.update(0.05);
      const near = peds.list.filter((p) => p.xing);
      const still = near.filter((p) => !p.xing!.walking && Math.hypot(p.vx, p.vz) < 0.05);
      most = Math.max(most, still.length);
      still.forEach((p, k) => { for (let m = 0; m < k; m++) waiting = Math.min(waiting, Math.hypot(p.x - still[m].x, p.z - still[m].z)); });
      // na vozovce ve stejném směru
      const on = near.filter((p) => p.xing!.walking && p.xing!.q > p.xing!.cum[1] && p.xing!.q < p.xing!.cum[2]);
      on.forEach((p, k) => { for (let m = 0; m < k; m++) if (on[m].xing!.c === p.xing!.c && on[m].vx * p.vx + on[m].vz * p.vz > 0) walking = Math.min(walking, Math.hypot(p.x - on[m].x, p.z - on[m].z)); });
    }
    if (process.env.PED_SPACING_LOG) console.log(_name, { waiting, walking, most, ...peds.stats });
    expect(peds.stats.crossed).toBeGreaterThan(20);
    expect(most, 'čekajících najednou').toBeGreaterThanOrEqual(atOnce);
    expect(waiting).toBeGreaterThanOrEqual(STAND_GAP - 0.05);
    expect(walking).toBeGreaterThanOrEqual(0.5);
  }, 60_000);

  it('parta čeká na zdrženého člena, a kdo zůstal za vozovkou, dojde za ní', () => {
    const [x, z] = toLocal(50.0750, 14.4305), { peds, inner, ctx } = pedRig(x, z), { carDegree, stops } = signals(ctx);
    const crossings = new CrossingIndex(graph, carDegree, stops);
    peds.setRoads(quietRoads(graph, crossings, () => inner.now));
    const tx = Math.floor(x / 500), tz = Math.floor(z / 500);
    for (let i = tx - 1; i <= tx + 1; i++) for (let j = tz - 1; j <= tz + 1; j++) {
      const tile = decodeTile(readFileSync(`public/data/world/t_${i}_${j}.bin`));
      crossings.ensureTile(`${i},${j}`); peds.addChunk(`${i},${j}`, tile.roads, tile.areas);
    }
    let held = 0, joined = 0;
    for (let round = 0; round < 3; round++) {
      let party: typeof peds.list = [];
      for (let i = 0; i < 6000 && !party.length; i++) { peds.update(0.05); party = peds.list.find((p) => p.group && p.xing && !p.xing.walking && p.group.members.every((q) => q.xing))?.group?.members ?? []; }
      const [lead, late] = party;
      late.talkLeft = 40; // někdo ho oslovil
      for (let i = 0; i < 600; i++) { peds.update(0.05); expect(lead.xing?.walking ?? false).toBe(false); }
      held++;
      // zdržení až po vykročení vedoucího
      late.talkLeft = 0;
      for (let i = 0; i < 2400 && lead.xing && !lead.xing.walking; i++) peds.update(0.05);
      if (!lead.xing) continue; // nedočkali se
      late.xing!.walking = false; late.talkLeft = 1e6;
      for (let i = 0; i < 1200 && lead.xing; i++) peds.update(0.05);
      late.talkLeft = 0;
      for (let i = 0; i < 2400 && (late.xing || Math.hypot(late.x - lead.x, late.z - lead.z) > 3); i++) peds.update(0.05);
      expect(late.group).toBe(lead.group);
      expect(Math.hypot(late.x - lead.x, late.z - lead.z)).toBeLessThan(3);
      joined++;
    }
    expect(held).toBe(3); expect(joined).toBeGreaterThan(0);
  }, 60_000);

  it('chodník nevede vnitřkem světelné křižovatky a kolem ní zůstane', () => {
    // Jiráskovo náměstí: trasy vedly mezi jízdními pásy přes tramvajové koleje
    const [x, z] = toLocal(50.0757, 14.4140), { peds, inner, ctx } = pedRig(x, z), { carDegree, stops } = signals(ctx);
    const crossings = new CrossingIndex(graph, carDegree, stops);
    peds.setRoads(quietRoads(graph, crossings, () => inner.now));
    const tx = Math.floor(x / 500), tz = Math.floor(z / 500);
    for (let i = tx - 1; i <= tx + 1; i++) for (let j = tz - 1; j <= tz + 1; j++) {
      const tile = decodeTile(readFileSync(`public/data/world/t_${i}_${j}.bin`));
      crossings.ensureTile(`${i},${j}`); peds.addChunk(`${i},${j}`, tile.roads, tile.areas);
    }
    const byCtrl = new Map<number, [number, number][]>();
    for (const c of crossings.list) if (c.ctrl >= 0) byCtrl.set(c.ctrl, [...(byCtrl.get(c.ctrl) ?? []), [c.x, c.z]]);
    const hulls = [...byCtrl.values()].map(convexHull).filter((h) => h.length > 2);
    const world = peds as unknown as { sources: { query(x: number, z: number, r: number): unknown[] }; build(s: unknown): { side: number; len: number }[]; sample(p: unknown, s: number): { x: number; z: number } };
    let within = 0, around = 0;
    for (const src of world.sources.query(x, z, 600)) for (const p of world.build(src)) if (p.side) for (let s = 0.5; s < p.len; s++) {
      const q = world.sample(p, s);
      if (hulls.some((h) => insideHull(q.x, q.z, h, 1.5))) within++; else around++;
    }
    if (process.env.PED_SPACING_LOG) console.log('křižovatky', hulls.length, { within, around });
    expect(hulls.length).toBeGreaterThan(5);
    expect(within).toBe(0);
    expect(around).toBeGreaterThan(20_000);
  }, 60_000);

  it('odhadnutý chodník nevede středním dělicím pásem, vnější zůstane', () => {
    // čtyřproudová silnice u Libeňského mostu: dvě vozovky vedle sebe
    const [x, z] = toLocal(50.10845, 14.44378), { peds, inner, ctx } = pedRig(x, z), { carDegree, stops } = signals(ctx);
    peds.setRoads(quietRoads(graph, new CrossingIndex(graph, carDegree, stops), () => inner.now));
    const tile = decodeTile(readFileSync(`public/data/world/t_${Math.floor(x / 500)}_${Math.floor(z / 500)}.bin`));
    peds.addChunk('a', tile.roads, tile.areas);
    type Built = { side: number; len: number };
    const world = peds as unknown as { sources: { query(x: number, z: number, r: number): { road?: { id: number } }[] }; build(s: unknown): Built[] };
    const own = world.sources.query(x, z, 60).find((s) => s.road?.id === 328056089)!, length = [1, -1].map((side) => world.build(own).filter((p) => p.side === side).reduce((n, p) => n + p.len, 0));
    expect(Math.min(...length)).toBeLessThan(20);
    expect(Math.max(...length)).toBeGreaterThan(100);
  });

  function signals(ctx: ReturnType<typeof pedRig>['ctx']) {
    Object.assign(ctx.world, { onTileLoaded: [], onTileUnloaded: [], tiles: new Map() });
    const traffic = new Traffic(ctx, { current: null, vehicles: [] } as never, () => [], () => 'clear', () => 0, () => []);
    traffic.setGraph(graph);
    return traffic as unknown as { carDegree: ArrayLike<number>; stops: SignalStop[] };
  }
});
