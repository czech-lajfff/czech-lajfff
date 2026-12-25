import { describe, expect, it } from 'vitest';
import { createDailyBoard, dailySeed, emptyMilestones, readMilestones, recordOutdoorTravel, recordPhoto,
  recordShift, recordShiftStart, seasonForMonth, seasonProgress } from './milestoneLogic';
import { sanitizeSave, SAVE_VERSION } from '../save/Save';
import type { MilestoneSave } from './milestoneLogic';

const input = (overrides: Partial<Parameters<typeof createDailyBoard>[0]> = {}) => ({
  date: '2026-12-18', weekday: 5, seconds: 12 * 3600, month: 12, weather: 'clear', photos: [],
  photoTargets: ['orloj', 'hrad', 'letna'], weatherSafePhotos: ['orloj', 'hrad'],
  visitTargets: ['orloj', 'hrad', 'letna', 'stromovka'], winterSafeVisits: ['orloj', 'hrad', 'stromovka'],
  ...overrides,
});

describe('odznaky a denní výzvy', () => {
  it('používá stabilní seed pražského data a vygeneruje tři úkoly bez peněžní odměny', () => {
    const a = createDailyBoard(input()), b = createDailyBoard(input());
    expect(dailySeed('2026-12-18')).toBe(dailySeed('2026-12-18'));
    expect(a).toEqual(b);
    expect(a.seed).not.toBe(dailySeed('2026-12-19'));
    expect(a.challenges).toHaveLength(3);
    expect(a.challenges.every(c => c.done === false && !('reward' in c))).toBe(true);
    expect(new Set(a.challenges.map(c => c.id)).size).toBe(3);
  });

  it('při mlze či sněhu a v zimě vybírá jen bezpečné cíle a neopakuje již vyfocené místo', () => {
    const board = createDailyBoard(input({ weather: 'snow', photos: ['orloj'] }));
    const photo = board.challenges.find(c => c.kind === 'photo');
    const visits = board.challenges.filter(c => c.kind === 'visit');
    expect(photo?.target).toBe('hrad');
    expect(visits.every(c => ['orloj', 'hrad', 'stromovka'].includes(c.target))).toBe(true);
    expect(board.challenges.some(c => c.kind === 'photo' && c.target === 'orloj')).toBe(false);
  });

  it('nabízí pro směnu jen směny dostupné celý den a nevybírá zavírající brigády', () => {
    const board = createDailyBoard(input({ weekday: 0, seconds: 18 * 3600 }));
    expect(board.challenges.filter(c => c.kind === 'shift').every(c => c.target === 'leaflets' || c.target === 'upkeep')).toBe(true);
    expect(board.challenges.some(c => c.kind === 'shift')).toBe(true);
  });

  it('denní úkol splní až skutečná fotka, návštěva nebo start směny; odznak směny až po dokončení', () => {
    let state: MilestoneSave = { ...emptyMilestones(), daily: createDailyBoard(input()) };
    const board = state.daily!;
    const photo = board.challenges.find(c => c.kind === 'photo')!;
    const shift = board.challenges.find(c => c.kind === 'shift')!;
    state = recordPhoto(state, photo.target);
    state = recordShiftStart(state, shift.target as 'leaflets' | 'upkeep');
    expect(state.daily!.challenges.find(c => c.id === photo.id)?.done).toBe(true);
    expect(state.daily!.challenges.find(c => c.id === shift.id)?.done).toBe(true);
    expect(state.shifts).toEqual([]);
    state = recordShift(state, shift.target as 'leaflets' | 'upkeep');
    expect(state.shifts).toContain(shift.target);
  });

  it('sezóny a noční odznak vyžadují uvěřitelný pohyb venku, ne teleport', () => {
    const state = emptyMilestones();
    expect(recordOutdoorTravel(state, 'winter', 20, true)).toBe(state);
    let travelled = state;
    for (let i = 0; i < 50; i++) travelled = recordOutdoorTravel(travelled, 'winter', 5, i === 0);
    expect(travelled.seasons).toContain('winter');
    expect(travelled.night).toBe(false);
    for (let i = 0; i < 20; i++) travelled = recordOutdoorTravel(travelled, 'winter', 5, true);
    expect(travelled.night).toBe(true);
    expect(seasonForMonth(3)).toBe('spring');
    expect(seasonProgress(travelled, 'winter')).toBe(1);
  });

  it('starší save migruje na prázdný stav a poškozený board se zahodí', () => {
    expect(readMilestones(undefined)).toEqual(emptyMilestones());
    const migrated = readMilestones({ careers: ['taxi', 'not-a-career'], daily: { date: '2026-12-18', seed: 1, challenges: [] } });
    expect(migrated.careers).toEqual(['taxi']);
    expect(migrated.daily).toBeNull();
  });

  it('přidá pole do starého savu bez změny verze a uchová nový stav při migraci tam i zpět', () => {
    const def = { pos: [0, 0] as [number, number], heading: 0, money: 1500 };
    const old = sanitizeSave({ v: 1, pos: [1, 2] }, def)!;
    expect(old.milestones).toEqual(emptyMilestones());
    expect(old.v).toBe(SAVE_VERSION);
    const saved = { v: SAVE_VERSION, pos: [1, 2], milestones: { ...emptyMilestones(), careers: ['taxi'] } };
    expect(sanitizeSave(JSON.parse(JSON.stringify(saved)), def)?.milestones?.careers).toEqual(['taxi']);
  });
});
