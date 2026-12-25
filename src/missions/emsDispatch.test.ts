import { describe, expect, it } from 'vitest';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { RoadGraph } from '../roads/RoadGraph';
import { MissionRunner as runner } from './MissionRunner';
import { chooseEmsCase, EMS_BREATHING_CHECK_SECONDS, EMS_CASES, type EmsConditions } from './emsCases';
import { ambulanceRating, emsDispatch, emsFootSteps, emsObjectives, emsSteps, nearestEmsHospital } from './emsDispatch';

const graph = new RoadGraph(readRoads());
const base = { x: -4143, z: -464 };
const spring: EmsConditions = { temp: 14, month: 4, hour: 12, snow: false };
const winter: EmsConditions = { temp: -3, month: 1, hour: 18, snow: true };
const summer: EmsConditions = { temp: 31, month: 7, hour: 15, snow: false };
const pick = (rank: number, c: EmsConditions) => new Set(Array.from({ length: 200 }, (_, i) => chooseEmsCase(i / 200, rank, c).id));

describe('případy záchranky', () => {
  it('odpovídají počasí, ročnímu období a stupni kariéry', () => {
    expect(pick(1, winter).has('ems.ice')).toBe(true);
    expect(pick(1, summer).has('ems.ice')).toBe(false);
    expect(pick(1, summer).has('ems.heat')).toBe(true);
    expect(pick(1, spring).has('ems.heat')).toBe(false);
    expect([...pick(1, summer)].some(id => EMS_CASES.find(c => c.id === id)!.urgent)).toBe(false);
    expect(pick(2, spring).has('ems.chest')).toBe(true);
    expect(pick(2, spring).has('ems.unresponsive')).toBe(false);
    expect(pick(3, spring).has('ems.unresponsive')).toBe(true);
    expect(pick(1, spring).size).toBeGreaterThanOrEqual(5);
  });

  it('na každém stupni lze pacienta převézt i ošetřit na místě a dýchání se kontroluje 10 sekund', () => {
    for (const c of [spring, winter, summer]) for (const rank of [1, 2, 3])
      expect(new Set([...pick(rank, c)].map(id => EMS_CASES.find(k => k.id === id)!.transport)).size).toBe(2);
    expect(EMS_BREATHING_CHECK_SECONDS).toBe(10);
    for (const c of EMS_CASES) {
      expect(c.checks.length).toBeGreaterThan(1);
      for (const k of c.checks) if (k.label === 'ems.check.breathing') expect(k.seconds).toBe(EMS_BREATHING_CHECK_SECONDS);
    }
  });
});

describe('výzva', () => {
  it('se opakuje podle semínka, míří do mnoha ulic a k více příjmům', () => {
    const calls = Array.from({ length: 30 }, (_, seed) => emsDispatch(seed, 2, base, spring, graph)!);
    expect(emsDispatch(4, 2, base, spring, graph)).toEqual(calls[4]);
    expect(new Set(calls.map(c => c.site.street)).size).toBeGreaterThan(18);
    const fromBothBanks = [...calls, ...Array.from({ length: 30 }, (_, seed) => emsDispatch(seed, 2, { x: 2500, z: 0 }, spring, graph)!)];
    expect(new Set(fromBothBanks.map(c => c.hospital.label)).size).toBeGreaterThanOrEqual(3);
    for (const c of calls) {
      expect(c.spec.objectives).toHaveLength(c.steps.length);
      expect(c.steps.length).toBeLessThanOrEqual(16);
      expect(c.spec.limit).toBeGreaterThan(540);
      // Dojezd výjezdové skupiny do 20 minut (zákon č. 374/2011 Sb.) pohodlně zahrnuje nejdelší trasu výzvy.
      expect(c.site.meters / (25 / 3.6)).toBeLessThan(20 * 60);
    }
  });

  it('po rozhodnutí na místě zbude jen návrat do vozu a hotové kroky se nemění', () => {
    const kind = EMS_CASES.find(c => !c.transport)!, p = { x: 0, z: 0 };
    const places = { scene: p, patient: p, loading: p, hospital: p, desk: p };
    const full = emsSteps(kind, true), short = emsSteps(kind, false);
    const mode = { kind: 'vehicle', id: 'v' } as const;
    let m = runner.accept(runner.offer({ id: 'a', kind: 'ambulance', vehicleId: 'v', base: 0, limit: 900,
      objectives: emsObjectives(kind, full, places), footSteps: emsFootSteps(full) }), mode);
    m = runner.advance(m, { mode, dt: 1, position: p, speed: 0 });
    expect(m.step).toBe(1);
    const done = m.objectives[0];
    m = runner.replan(m, emsObjectives(kind, short, { ...places, patient: { x: 5, z: 0 } }, m.objectives.slice(0, 1)), emsFootSteps(short));
    expect(m.objectives[0]).toBe(done);
    expect(m.objectives[1]).toMatchObject({ kind: 'interactHold', at: { x: 5 } });
    expect(full.at(-1)).toBe('handover');
    expect(short.at(-1)).toBe('board');
    expect(m.objectives).toHaveLength(short.length);
    expect(() => runner.replan(m, [{ kind: 'confirm' }, { kind: 'confirm' }])).toThrow(RangeError);
  });
});

it('chybné rozhodnutí sníží hvězdy, ne odpracovanou mzdu', () => {
  expect(ambulanceRating(600, 1200)).toMatchObject({ stars: 5, pay: 78, protectedPay: 78 });
  expect(ambulanceRating(600, 1200, 1)).toMatchObject({ stars: 4, pay: 78 });
});

it('po úrazu hráče zvolí nejbližší příjem', () => {
  expect(nearestEmsHospital(-4000, -500).label).toBe('ems.uvn');
  expect(nearestEmsHospital(200, -500).label).toBe('ems.frantisek');
  expect(nearestEmsHospital(100, 1500).label).toBe('ems.vfn');
});
