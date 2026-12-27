import { preparedTest } from '../lib/preparedTest';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Polyline } from '../../src/core/util';
import type { TransitData } from '../../src/data/types';
import { applyShifts, buildLaneShifts } from '../../src/transit/laneShift';
import SHIFTS from '../../src/transit/laneShifts.json';
import { brakeNow, drive, stopAtWall, stopsAlong, type Mover } from '../../src/transit/transitMotion';
import { mergeTransitData } from '../../src/transit/transitData';
import { TransitSpacing } from '../../src/transit/transitSpacing';
import { simulate } from '../lib/transitDay';

const read = (file: string) => JSON.parse(readFileSync(`public/data/${file}.json`, 'utf8'));
// koleje vlaků jsou v transit-osm.json, bez něj by vlaky nejely po staničních kolejích
const data = mergeTransitData(read('transit') as TransitData, read('transit-osm'));
const car = (pts: number[], s: number, stopS: number[] = [], over: Partial<Mover> = {}): Mover => {
  const next = stopS.findIndex((x) => x > s);
  return { line: { track: new Polyline(pts), stopS }, kind: 'tram', s, speed: 0, dwell: 0, next: next < 0 ? stopS.length : next, stoppedAt: -1, length: 30, ...over };
};
/** odjede `seconds` a vrátí nejmenší mezeru čela a zádi na společné trase */
function run(cars: Mover[], seconds: number, each: () => void, watched = false): TransitSpacing<Mover> {
  const space = new TransitSpacing<Mover>();
  if (watched) space.watched = () => true;
  for (const c of cars) space.add(c);
  for (let t = 0; t < seconds; t += 0.05) {
    for (const c of cars) {
      const back = space.backs(c, 0.05);
      if (back) { c.s -= back; c.speed = 0; } else if (c.dwell > 0) c.dwell -= 0.05; else drive(c, 0.05, space.hold(c));
    }
    space.update(0.05);
    each();
  }
  return space;
}

describe('vozy MHD se neprojíždějí', () => {
  const line = [0, 0, 0, 600];

  it('druhý vůz počká za prvním a do společné zastávky vjede, až se uvolní', () => {
    const tram = car(line, 150, [200]), bus = car(line, 90, [200], { kind: 'bus', length: 12 });
    let gap = Infinity, waited = false;
    run([tram, bus], 60, () => {
      gap = Math.min(gap, tram.s - tram.length - bus.s);
      if (tram.dwell > 0 && bus.speed === 0 && bus.s < 170) waited = true;
    });
    expect(gap).toBeGreaterThan(0.5);
    expect(waited).toBe(true);
    expect(bus.s).toBeGreaterThan(190);
  });

  it('na křížení jede jen jeden a druhý po něm pokračuje', () => {
    const a = car([-200, 0, 200, 0], 120), b = car([0, -200, 0, 200], 118);
    run([a, b], 60, () => {
      const [ax] = a.line.track.sample(a.s), bz = b.line.track.sample(b.s)[1];
      const inA = ax > -2 && ax - a.length < 2, inB = bz > -2 && bz - b.length < 2;
      expect(inA && inB).toBe(false);
    });
    expect(a.s).toBeGreaterThan(300);
    expect(b.s).toBeGreaterThan(300);
  });

  it('kruh čekajících: přednost dostane vůz s volnem před sebou, skrz se jede až po dlouhém stání', () => {
    // čtyři trasy kolem bloku 24 m, každý vůz stojí čelem před křížením a zádí v tom předchozím
    const cars = [[-200, 0, 200, 0], [24, -200, 24, 200], [200, 24, -200, 24], [0, 200, 0, -200]].map((pts) => car(pts, 0));
    [212, 212, 188, 188].forEach((s, i) => { cars[i].s = s; });
    let first = Infinity, t = 0;
    const from = cars.map((c) => c.s), space = run(cars, 200, () => { t += 0.05; if (space_passes() && first === Infinity) first = t; });
    function space_passes() { return cars.some((c, i) => c.s > from[i] + 12); }
    expect(cars.every((c, i) => c.s > from[i] + 60)).toBe(true);
    expect(space.passes).toBeLessThanOrEqual(1);
    if (space.passes) expect(first).toBeGreaterThan(35);
  });

  it('dva vozy proti sobě na jedné koleji: jeden vycouvá, skrz se neprojede', () => {
    // splítka 60 m mezi dvěma kolejemi, oba vozy už v ní stojí čelem k sobě
    const a = car([0, 0, 200, 0, 210, 3, 260, 3, 270, 0, 500, 0], 236), b = car([500, 6, 270, 6, 260, 3, 210, 3, 200, 6, 0, 6], 262);
    let near = Infinity;
    const from = [a.s, b.s], space = run([a, b], 240, () => {
      const p = a.line.track.sample(a.s), q = b.line.track.sample(b.s);
      near = Math.min(near, Math.hypot(p[0] - q[0], p[1] - q[1]));
    }, true);
    expect(space.passes).toBe(0);
    expect(space.retreats).toBeGreaterThan(0);
    expect(near).toBeGreaterThan(1);
    expect(a.s - from[0]).toBeGreaterThan(100);
    expect(b.s - from[1]).toBeGreaterThan(100);
  });

  for (const [name, brake] of [['zabrzdí po upozornění', true], ['nezabrzdí', false]] as const) it(`vůz řízený hráčem do stojícího vozu nevjede, když řidič ${name}`, () => {
    const parked = car(line, 400), mine = { ...car(line, 60), driven: true }, space = new TransitSpacing<Mover & { driven?: boolean }>();
    space.add(parked); space.add(mine);
    let hit = 0, warned = 0, since = 0;
    for (let t = 0; t < 90; t += 1 / 30) {
      const wall = space.wall(mine), from = mine.s;
      if (brakeNow('tram', mine.speed, wall.at - mine.s, wall.pace)) warned ||= t;
      since = warned ? t - warned : 0;
      mine.speed = Math.max(0, Math.min(14, mine.speed + (brake && since > 1 ? -1.2 : 1.3) / 30));
      mine.s += mine.speed / 30;
      hit = Math.max(hit, stopAtWall(mine, from, wall));
      space.update(1 / 30);
      expect(mine.s).toBeLessThanOrEqual(parked.s - parked.length);
    }
    expect(warned).toBeGreaterThan(0);
    if (brake) expect(hit).toBe(0); else { expect(hit).toBeGreaterThan(10); expect(parked.s - parked.length - mine.s).toBeLessThan(1); }
  });

  it('souběžné protisměrné koleje na sebe nečekají', () => {
    const a = car([0, 0, 0, 400], 40), b = car([3.2, 400, 3.2, 0], 40), space = run([a, b], 20, () => {});
    expect(space.waited(a) + space.waited(b)).toBe(0);
    expect(Math.min(a.s, b.s)).toBeGreaterThan(150);
  });

  it('vůz vjede na trasu, jen když je na jejím začátku volno', () => {
    const space = new TransitSpacing<Mover>(), stands = car(line, 30), waits = car(line, 0);
    space.add(stands);
    expect(space.free(waits)).toBe(false);
    space.remove(stands);
    expect(space.free(waits)).toBe(true);
  });
});

describe('trasy MHD', () => {
  it('zastávky jdou po trase popořadě i na lince se smyčkou', () => {
    const loop = new Polyline([0, 0, 0, 300, 200, 300, 200, 100, 1, 100, 1, 0]);
    const s = stopsAlong(loop, [{ x: 0, z: 90 }, { x: 200, z: 200 }, { x: 0, z: 50 }]);
    expect(s[0]).toBeCloseTo(90, 0);
    expect(s[2]).toBeGreaterThan(s[1]);
    for (const r of data.routes) for (const v of r.variants) {
      if (v.shape.length < 4 || r.mode === 'ferry') continue;
      const all = stopsAlong(new Polyline(v.shape), v.stops);
      all.forEach((x, i) => { if (i) expect(x, `${r.short} ${v.headsign} ${v.stops[i].name}`).toBeGreaterThan(all[i - 1] - 0.5); });
    }
  });

  preparedTest('posuny pruhů odpovídají jízdnímu řádu v repozitáři', 3, function* () {
    // tools/build-lane-shifts.ts čte samotný jízdní řád, sloučení mění pořadí linek
    const { routes } = read('transit') as TransitData;
    yield;
    const shifts = buildLaneShifts(routes);
    yield;
    expect(shifts).toEqual(SHIFTS);
    yield;
    const out = new Polyline(applyShifts([0, 0, 0, 100], [0, 0, 40, 2, 60, 2, 100, 0]));
    expect(out.sample(out.length / 2)[0]).toBeCloseTo(-2, 1);
  });

  it('v ranní špičce se vozy v ulicích překrývají nejvýš výjimečně', () => {
    const r = simulate({ ...data, routes: data.routes.filter((x) => x.mode !== 'rail') }, { from: 7.5, to: 7.6, dt: 0.1, spacing: true });
    expect(r.prekryvPodil).toBeLessThan(0.0005);
    expect(r.nejdelsiCekani).toBeLessThan(200);
  }, 60_000);

  it('vlaky se potkávají na téže koleji jen na jednokolejkách a zhlavích', () => {
    const r = simulate({ ...data, routes: data.routes.filter((x) => x.mode === 'rail') }, { from: 7.5, to: 7.8, dt: 0.1, spacing: true });
    expect(r.prekryvPodil).toBeLessThan(0.03);
    expect(r.nejdelsiCekani).toBeLessThan(300);
  }, 60_000);
});
