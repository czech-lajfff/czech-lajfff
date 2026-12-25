import { it, expect } from 'vitest';
import { FANTA_DOOR, FANTA_SPAWN } from '../../src/interiors/fantaPlan';
import { FLATS, AREA, monthsDue, readFlat, type FlatSave } from '../../src/activities/flatLogic';
import { SAVE_VERSION, sanitizeSave } from '../../src/save/Save';
const lease: FlatSave = { id: 'vinohrady', tenure: 'rent', month: 2028 * 12, day: 31, inside: true };
it('účtuje skutečné měsíce včetně přestupného února, bez dvojí platby', () => {
  const due = (m: number, d: number, paid = 0) => monthsDue({ ...lease, month: lease.month + paid }, { y: 2028, m, d });
  expect([due(2,28), due(2,29), due(2,29,1), due(3,30,1), due(3,31), due(12,31)]).toEqual([0,1,0,0,2,11]);
  expect(monthsDue({ ...lease, tenure: 'owned' }, { y: 2029, m: 1, d: 31 })).toBe(0);
  expect(FLATS.map(f => f.rate * AREA)).toEqual([15360, 15060]);
});
it('starší save zachová peníze; smlouva musí mít platnou identitu i datum', () => {
  const s = sanitizeSave({ v: 4, money: 123 }, { pos: [0,0], heading: 0, money: 0 });
  expect(s?.flat).toBeUndefined(); expect(s?.money).toBe(123);
  expect(readFlat(lease)).toEqual(lease);
  for (const bad of [{ id: 'x' }, { month: Infinity }, { day: 0 }, { tenure: false }])
    expect(readFlat({ ...lease, ...bad })).toBeUndefined();
});

it('save v5 zachová byt i při obnově Fantovy haly, brigády, sportu a pobytu', () => {
  const def = { pos: [0, 0] as [number, number], heading: 0, money: 0 };
  const save = {
    v: 5, money: 24640, pos: [FANTA_DOOR.x, FANTA_DOOR.z], fantaHall: { ...FANTA_SPAWN, heading: 0 },
    walkingShift: { job: 'leaflets', done: 2, elapsed: 19, work: 3, until: 10000 },
    sportRecords: { routeTimes: { letna: 23 }, disciplineScores: { beh: 150 } },
    lodging: { id: 17, day: 20797, nights: 2, paid: true, inside: false },
    jobs: { guide: { completed: 2, best: 5 } },
  };
  const before = sanitizeSave(save, def);
  expect(before).toMatchObject({ ...save, v: SAVE_VERSION });
  expect(before?.flat).toBeUndefined();
  const flat = { ...lease, inside: false };
  expect(sanitizeSave(JSON.parse(JSON.stringify({ ...before, flat })), def)).toMatchObject({ ...save, v: SAVE_VERSION, flat });
});
