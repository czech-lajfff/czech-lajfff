import { describe, expect, it } from 'vitest';
import { MissionRunner } from './MissionRunner';
import { aligned, BED_Y, CARGO_Z, DROP_Z, rateTow, readTowSave, relative, resumeTow, stop, TOW_DEPOT, TOW_FEE, TOW_ID, TOW_LOAD, TOW_UNLOAD, towMission, winch } from './towLogic';

const truck = { ...TOW_DEPOT, heading: Math.PI / 2 };
const target = { x: truck.x - 9.5, z: truck.z + 3.6, heading: truck.heading, approach: TOW_DEPOT };
const mode = { kind: 'vehicle', id: TOW_ID } as const;

describe('Odtahová služba', () => {
  it('přijímá jen zastavení před vozem ve stejném směru', () => {
    const p = relative(truck, target);
    expect(p.x).toBeCloseTo(-3.6);
    expect(p.z).toBeCloseTo(-9.5);
    expect(aligned(truck, target)).toBe(true);
    expect(aligned({ ...truck, heading: -Math.PI / 2 }, target)).toBe(false);
    expect(aligned(truck, { ...target, z: target.z + 3 })).toBe(false);
    expect(aligned(truck, { ...target, x: target.x + 5 })).toBe(false);
    expect(stop(-0.2)).toBe(true);
    expect(stop(-0.6)).toBe(false);
  });

  it('zasune plošinu a upevní náklad ve stejné místní poloze bez ohledu na výchozí postavení', () => {
    for (const z of [-8.85, DROP_Z, -10.99]) {
      const start = { x: 3, z, y: 0.4, heading: 0.25 };
      expect(winch(0, start)).toMatchObject({ tilt: 0, x: start.x, y: start.y });
      expect(winch(0, start).z).toBeCloseTo(z);
      expect(winch(0.55, start).tilt).toBeGreaterThan(0.1);
      expect(winch(1, start)).toMatchObject({ tilt: 0, x: 0, y: BED_Y, heading: 0 });
      expect(winch(1, start).z).toBeCloseTo(CARGO_Z);
    }
  });

  it('používá kroky a jednorázovou výplatu MissionRunneru; bez animace se nic nepředá', () => {
    const start = towMission(target);
    const load = { mode, position: truck, dt: TOW_LOAD };
    expect(MissionRunner.advance(start, load).step).toBe(0);
    const carrying = MissionRunner.advance(start, { ...load, holding: true });
    expect(carrying.step).toBe(1);
    expect(MissionRunner.advance(carrying, { mode, position: { x: 0, z: 0 }, dt: TOW_UNLOAD, holding: true }).state).toBe('active');
    const done = MissionRunner.advance(carrying, { mode, position: TOW_DEPOT, dt: TOW_UNLOAD, holding: true, damage: 150 }, rateTow);
    expect(done.state).toBe('done');
    expect(done.rating?.pay).toBe(TOW_FEE - 150);
    expect(MissionRunner.payout(carrying, done)).toBe(TOW_FEE - 150);
    expect(MissionRunner.payout(done, done)).toBe(0);
  });

  it('po obnově odečte původní škodu a prudký manévr jen jednou', () => {
    const saved = readTowSave({ v: 1, job: { step: 1, target, truck, clock: 60, roughEvents: 1, damage: 150 } });
    const carrying = resumeTow(saved.job!);
    const done = MissionRunner.advance(carrying, { mode, position: TOW_DEPOT, dt: TOW_UNLOAD, holding: true }, rateTow);
    expect(done.rating).toEqual({ stars: 3, pay: TOW_FEE - 150, tip: 0 });
    expect(MissionRunner.payout(carrying, done)).toBe(TOW_FEE - 150);
    expect(MissionRunner.payout(done, done)).toBe(0);
  });

  it('migruje chybějící data a validuje obnovu naloženého vozu', () => {
    expect(readTowSave(undefined)).toEqual({ v: 1, completed: 0 });
    const job = { step: 1, target, truck, clock: 60, roughEvents: 1, damage: 150 };
    expect(readTowSave({ v: 1, job, completed: 2 }).job).toEqual(job);
    const parked = (tunnelId: number) => readTowSave({ v: 1, job: { ...job, truck: { ...truck, tunnelId } } }).job?.truck;
    expect(parked(28273612)?.tunnelId).toBe(28273612);
    expect(parked(0.5)).toEqual(truck);
    expect(readTowSave({ v: 2, job }).job).toBeUndefined();
    expect(readTowSave({ v: 1, job: { ...job, truck: { ...truck, z: Infinity } } }).job).toBeUndefined();
    expect(readTowSave({ v: 1, job: { ...job, damage: -500 } }).job).toBeUndefined();
  });
});
