import { describe, expect, it } from 'vitest';
import { sanitizeSave, SAVE_VERSION, type SaveDefaults } from '../../src/save/Save';

const DEF: SaveDefaults = { pos: [0, 0], heading: 0, money: 1500 };
const base = { v: SAVE_VERSION, pos: [10, 20] as [number, number], heading: 0, money: 1500 };

describe('osobní cíl cesty v uložení', () => {
  it('starší save bez cíle se načte beze změny', () => {
    const save = sanitizeSave(base, DEF)!;
    expect(save.waypoint).toBeUndefined();
    expect(save.pos).toEqual([10, 20]);
  });

  it('uložený cíl zůstane s druhem, id a souřadnicemi', () => {
    const waypoint = { kind: 'duty' as const, id: 'ambulance', x: -889.79, z: 2606.29, walk: true as const };
    const save = sanitizeSave({ ...base, waypoint }, DEF)!;
    expect(save.waypoint).toEqual(waypoint);
  });

  it('neplatný cíl zahodí a zbytek save nechá', () => {
    expect(sanitizeSave({ ...base, waypoint: { kind: 'custom', id: '', x: 'tam', z: 1 } }, DEF)?.waypoint).toBeUndefined();
    expect(sanitizeSave({ ...base, waypoint: { kind: 'duty', id: 'ambulance', x: 1e9, z: 1 } }, DEF)?.waypoint).toBeUndefined();
    expect(sanitizeSave({ ...base, waypoint: { kind: 'duty', id: 'neni', x: 1, z: 1 } }, DEF)?.waypoint).toBeUndefined();
    expect(sanitizeSave({ ...base, waypoint: { x: 1, z: 1, label: 'A' } }, DEF)?.pos).toEqual([10, 20]);
  });
});
