import { describe, expect, it } from 'vitest';
import { nextShifts, readEmployment, workEffort, type Employment } from './workPlan';

const job: Employment = { kind: 'inspector', since: 0, place: { x: 10, z: -20 } };

describe('rozvrh stálého úvazku', () => {
  it('od pátku přeskočí víkend, začíná v 6 pražského času a platí 8 hodin', () => {
    // pátek 18. 12. 2026 5:00 UTC = 6:00 v Praze
    const start = Date.UTC(2026, 11, 18, 5), shifts = nextShifts(job, start - 1000, 2);
    expect(shifts.map((s) => s.fromMs)).toEqual([start, Date.UTC(2026, 11, 21, 5)]);
    expect(shifts[0]).toMatchObject({ toMs: start + 8.5 * 3600000, effort: 'walk', payCents: 8 * 256 * 100, place: { x: 10, z: -20 } });
  });
  it('drží 6:00 i přes změnu času', () => {
    // letní čas začíná v neděli 28. 3. 2027
    expect(nextShifts(job, Date.UTC(2027, 2, 26, 4), 2).map((s) => s.fromMs)).toEqual([Date.UTC(2027, 2, 26, 5), Date.UTC(2027, 2, 29, 4)]);
  });
  it('rozběhnutá směna zůstává se stejným id, skončená a směna před nástupem ne', () => {
    const start = Date.UTC(2026, 11, 21, 5), before = nextShifts(job, start - 1, 1)[0];
    expect(nextShifts(job, start + 3600000, 1)[0]).toEqual(before);
    expect(nextShifts(job, before.toMs, 1)[0].id).not.toBe(before.id);
    expect(nextShifts({ ...job, since: start + 1 }, start + 2, 1)[0].fromMs).toBe(start + 86400000);
  });
  it('bez úvazku nic, řidič bere tarif DPP a sedí', () => {
    expect(nextShifts(null, 0)).toEqual([]);
    expect(nextShifts({ ...job, kind: 'bus' }, 0, 1)[0]).toMatchObject({ effort: 'awake', payCents: 215600 });
    expect(workEffort('courier')).toBe('walk');
  });
  it('poškozený záznam zahodí', () => {
    expect(readEmployment(JSON.parse(JSON.stringify(job)))).toEqual(job);
    for (const bad of [null, [], {}, { ...job, kind: 'taxi' }, { ...job, kind: 'toString' }, { ...job, since: '1' }, { ...job, place: null }, { ...job, place: { x: NaN, z: 1 } }]) expect(readEmployment(bad)).toBeNull();
  });
});
