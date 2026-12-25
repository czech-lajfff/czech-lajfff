import { describe, expect, it } from 'vitest';
import { addSpan, coverMovement, maintenanceKind, rateCoverage, shiftBase, type Span, type WorkSegment } from '../../src/activities/maintenanceLogic';
import { prepareWorkRoute } from '../../src/activities/maintenanceRoute';
import { decodeRoads, EDGE, encodeRoads, ROAD_CLASSES } from '../../src/data/roadCodec.mjs';
import { MissionRunner as runner } from '../../src/missions/MissionRunner';
import { RoadGraph, type RouteStep } from '../../src/roads/RoadGraph';
import { SAVE_VERSION, sanitizeSave } from '../../src/save/Save';
import { sanitizeMaintenance } from '../../src/save/maintenanceSave';

const seg: WorkSegment = { step: 0, x: 0, z: 0, dx: 1, dz: 0, radius: 2, length: 10, offset: 0 };

describe('pokrytí silnice', () => {
  it('sjednotí překryvy a opakovaný průjezd nezapočte', () => {
    const spans: Span[] = [[1, 2], [4, 8]];
    expect(addSpan(spans, 1.5, 5)).toBeCloseTo(2);
    expect(spans).toEqual([[1, 8]]);
    expect(addSpan(spans, 4, 7)).toBe(0);
  });

  it('ořízne pohyb na přidělený interval i šířku, nepočítá návrat, stání ani skok', () => {
    const spans: Span[][] = [[]];
    const pass = (a: [number, number], b: [number, number], dt = 0.5) =>
      coverMovement([seg], spans, { x: a[0], z: a[1] }, { x: b[0], z: b[1] }, dt);
    expect(pass([-2, 1], [1, 1])).toBeCloseTo(1);
    expect(pass([1, 1], [4, 1])).toBeCloseTo(3);
    expect(pass([4, 1], [2, 1])).toBe(0);
    expect(pass([4, 1], [4, 1])).toBe(0);
    expect(pass([4, 1], [10, 1], 0.05)).toBe(0);
    expect(pass([4, 2.2], [7, 2.2])).toBe(0);
    expect(pass([5, -2], [5, 2])).toBe(0);
    expect(pass([4, 3], [7, 1])).toBeCloseTo(1.5);
    expect(pass([8, 1], [11, 1])).toBeCloseTo(2);
    expect(spans[0]).toEqual([[0, 4], [5.5, 7], [8, 10]]);
  });

  it('plynule přechází mezi dvěma hranami bez dvojího pokrytí v uzlu', () => {
    const spans: Span[][] = [[], []];
    expect(coverMovement([seg, { ...seg, x: 10, step: 1 }], spans, { x: 9, z: 1 }, { x: 11, z: 1 }, 0.3)).toBe(2);
    expect(spans).toEqual([[[9, 10]], [[0, 1]]]);
  });
});

it('naplánovaná směna respektuje orientaci, spojitost a délku hran', () => {
  const g = new RoadGraph(decodeRoads(encodeRoads({
    names: ['Ulice'], nodes: [0, 100, 200, 300].map(x => ({ x, z: 0, flags: 0 })),
    ways: [{ id: 1, cls: ROAD_CLASSES.indexOf('residential'), lanes: 1, speed: 30, w: 4, flags: 0, surf: 0, name: 0 }],
    edges: [0, 1, 2].map(a => ({ a, b: a + 1, way: 0, flags: EDGE.CAR_F, shape: [] })),
  })));
  const steps: RouteStep[] = [{ edge: 0, s0: 10, s1: 100, forward: true }, { edge: 1, s0: 0, s1: 95, forward: true }];
  expect(prepareWorkRoute(g, steps)).toMatchObject({ meters: 185, lengths: [90, 95] });
  expect(prepareWorkRoute(g, [steps[0], { ...steps[1], edge: 2 }])).toBeNull();
  expect(prepareWorkRoute(g, [steps[0], { ...steps[1], edge: 99 }])).toBeNull();
  expect(prepareWorkRoute(g, [steps[0], { ...steps[1], forward: false, s0: 100, s1: 5 }])).toBeNull();
});

it('druh vybavení se řídí sezonou a povrchem; mzdy jsou převedeny z pracovních nabídek', () => {
  expect(maintenanceKind(1, 0.2, 0, -2, 0)).toBe('plough');
  expect(maintenanceKind(11, 0, 0, -2, 0.2)).toBe('salt');
  expect(maintenanceKind(2, 0, 0, -2, 0)).toBe('sweep');
  expect(maintenanceKind(6, 0, 0, 23, 0)).toBe('water');
  expect(maintenanceKind(6, 0, 0, 23, 0.8)).toBe('sweep');
  expect(maintenanceKind(10, 0.2, 0.2, -2, 0.2)).toBe('sweep');
  expect(shiftBase('salt', 3600)).toBeCloseTo(49000 / 174);
  expect(shiftBase('sweep', 3600)).toBeCloseTo(47500 / 174);
});

it('MissionRunner hlídá limit, hodnotí pokrytí i čas a vyplatí pouze jeden přechod', () => {
  const mode = { kind: 'vehicle', id: 'm' } as const;
  const m = runner.accept(runner.offer({ id: 'm', kind: 'maintenance', vehicleId: 'm', limit: 100, base: 30,
    objectives: [{ kind: 'coverage', minimum: 0.75, maxSpeed: 0.5 }] }), mode);
  const step = (dt: number, coverage: number, submitCoverage = true, speed = 0, id = mode.id as string) => runner.advance(m, {
    mode: { ...mode, id }, dt, position: { x: 0, z: 0 }, coverage, submitCoverage, speed,
  }, next => rateCoverage(coverage, next.clock, next.limit, next.base));
  expect(step(30, 0.74).state).toBe('active');
  expect(step(30, 1, true, 0.5).state).toBe('active');
  expect(step(30, 1, true, 0, 'jiný vůz').failure).toBe('mode');
  expect(step(30, 1, false).state).toBe('active');
  expect(step(101, 1).failure).toBe('timeout');
  const done = step(90, 0.9);
  expect(done.rating).toEqual({ stars: 3, pay: 27, tip: 0 });
  expect(step(40, 0.96).rating?.stars).toBe(5);
  expect(runner.payout(m, done)).toBe(27);
  expect(runner.payout(done, done)).toBe(0);
  // 25,8 Kč za pokrytí − 0,4 Kč škody. Zaokrouhluje se až při zúčtování.
  const damaged = runner.advance(m, {
    mode, dt: 20, position: { x: 0, z: 0 }, speed: 0, coverage: 0.86, submitCoverage: true, vehicleDamage: 0.4,
  }, next => rateCoverage(0.86, next.clock, next.limit, next.base));
  expect(runner.payout(m, damaged)).toBe(25);
});

const def = { pos: [0, 0] as [number, number], money: 1500, heading: 0 };
const courier = { deliveries: 3, earned: 120, ratingSum: 13, last: { stars: 4, reward: 38 } };

it('migrace v4 zachová pozici, peníze a celý účet kurýra', () => {
  expect(sanitizeSave({ v: 4, pos: [10, 20], money: 998, courier }, def)).toMatchObject({
    v: SAVE_VERSION, pos: [10, 20], money: 998, jobs: { stats: { courier }, interrupted: null },
  });
});

it('původní save větve s v5 a vrchními poli obnoví směnu i účet kurýra', () => {
  const result = { stars: 4, pay: 19, fraction: 0.96, seconds: 85 };
  const shift = {
    kind: 'salt', steps: [{ edge: 1, forward: true, s0: 0, s1: 80 }],
    spans: [[[2, 3], [1, 4]]], fingerprint: 99, clock: 10, truck: { x: 1, y: 1, z: 4, h: 2 },
  };
  const legacy = { v: 5, courier, maintenance: { last: result, shift } };
  const migrated = sanitizeSave(legacy, def);
  expect(migrated?.jobs).toMatchObject({
    stats: { courier }, maintenance: { last: result, shift: { ...shift, spans: [[[1, 4]]] } },
  });
  const reloaded = sanitizeSave(JSON.parse(JSON.stringify(migrated)), def);
  expect(reloaded).toEqual(migrated);
  expect(sanitizeMaintenance({ last: result, shift: { ...shift, clock: Infinity } })).toEqual({ last: result, shift: undefined });
});

it('save v5 po odevzdání obnoví jen výsledek vedle ostatních prací a sportu', () => {
  const saved = {
    v: 5, money: 1519,
    walkingShift: { job: 'leaflets', done: 2, elapsed: 19, work: 3, until: 10000 },
    sportRecords: { routeTimes: { letna: 23 }, disciplineScores: { beh: 150 } },
    jobs: {
      stats: { courier }, ratings: { taxi: { completed: 3, stars: 9, pay: 120, tips: 10 } },
      guide: { completed: 2, best: 5 },
      maintenance: { last: { stars: 4, pay: 19, fraction: 0.96, seconds: 85 } },
    },
  };
  const restored = sanitizeSave(JSON.parse(JSON.stringify(sanitizeSave(saved, def))), def);
  expect(restored).toMatchObject({ ...saved, v: SAVE_VERSION });
  expect(restored?.jobs.maintenance?.shift).toBeUndefined();
});
