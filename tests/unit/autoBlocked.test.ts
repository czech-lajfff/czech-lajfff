import { describe, expect, it } from 'vitest';
import { autoBlocked } from '../../src/auto/autoReturn';
import type { SaveData } from '../../src/save/Save';

const save = (o: Record<string, unknown>) => o as unknown as SaveData;

describe('samostatný život a rozdělaná práce', () => {
  it.each([
    ['dávka kurýra', { jobs: { courierRun: {} } }],
    ['jízda taxíkem', { jobs: { taxiRide: {} } }],
    ['placená služba', { jobs: { duty: {} } }],
    ['průvodcovská prohlídka', { jobs: { guide: { completed: 0, best: 0, active: {} } } }],
    ['směna údržby', { jobs: { maintenance: { shift: {} } } }],
    ['zakázka odtahu', { tow: { v: 1, completed: 0, job: {
      target: { x: -630, z: 150, heading: 0, approach: { x: -630, z: 150 } }, truck: { x: -640, z: 150, heading: 0 },
      step: 0, clock: 5, damage: 0, roughEvents: 0 } } }],
  ])('%s postavu nepustí', async (_name, state) => {
    if ('tow' in state) {
      const { TOW_DEPOT } = await import('../../src/missions/towLogic');
      const job = (state.tow as unknown as { job: { target: { x: number; z: number; approach: { x: number; z: number } }; truck: { x: number; z: number } } }).job;
      job.target = { ...job.target, x: TOW_DEPOT.x + 50, z: TOW_DEPOT.z, approach: { x: TOW_DEPOT.x + 50, z: TOW_DEPOT.z + 10 } };
      job.truck = { ...job.truck, x: TOW_DEPOT.x, z: TOW_DEPOT.z };
      const { readTowSave } = await import('../../src/missions/towLogic');
      expect(readTowSave(state.tow).job, 'zkušební zakázka musí být platná').toBeDefined();
    }
    expect(autoBlocked(save(state))).toBe(true);
  });

  it('statistiky, oprávnění a dokončená práce samostatný život nezastaví', () => {
    expect(autoBlocked(save({ jobs: {
      stats: { taxi: { completed: 9 }, courier: {} }, ratings: {}, taxi: { permitUntil: 1e9 }, employment: {}, interrupted: { kind: 'taxi', id: 'x', step: 1 },
      guide: { completed: 3, best: 5 }, maintenance: { last: { stars: 5, pay: 500, fraction: 1, seconds: 100 }, plough: { at: 1, swaths: [0, 0, 1, 1, 1] } },
    }, tow: { v: 1, completed: 4 } }))).toBe(false);
  });
});
