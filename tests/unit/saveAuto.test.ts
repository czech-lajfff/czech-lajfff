import { describe, expect, it } from 'vitest';
import { SAVE_VERSION, sanitizeSave } from '../../src/save/Save';

const defaults = { pos: [0, 0] as [number, number], heading: 0, money: 1500 };
const base = { v: SAVE_VERSION, pos: [120, -340] as [number, number], heading: 0, money: 900,
  energy: { level: 70, at: 1_800_000_000_000, rest: 'awake' },
  time: { day: 20_000, seconds: 3600 * 20 }, savedAt: '2026-12-17T19:00:00.000Z' };
const summary = { id: 'auto-a-b-b', fromMs: 1_800_000_000_000, toMs: 1_800_000_000_000 + 60_000,
  simulatedUntilMs: 1_800_000_000_000 + 60_000, energyBefore: 70, energyAfter: 69,
  sleepMs: 0, breakfasts: 0, reason: 'noActions', events: [] } as const;
const auto = { version: 1, enabled: true, cursorMs: 1_800_000_000_000 + 60_000,
  seed: 11, decision: 0, spentCents: 0, usedOpportunityIds: [], active: null,
  diary: [summary], unreadSummaryId: summary.id } as const;

describe('auto-mode save compatibility', () => {
  it('loads an older save without auto-mode as opted out', () => {
    const loaded = sanitizeSave(base, defaults);
    expect(loaded).not.toBeNull();
    expect(loaded?.auto).toBeUndefined();
  });

  it('načte deník pilotu, ale bez nových nastavení chce souhlas znovu', () => {
    const loaded = sanitizeSave({ ...base, auto }, defaults)!;
    expect(loaded.auto).toMatchObject({ enabled: false, consentAgain: true, unreadSummaryId: summary.id });
    expect(loaded.auto?.diary[0]).toMatchObject({ sleepMs: 0, workMs: 0, earnedCents: 0, rides: 0, events: [] });
    expect(loaded.energy).toEqual(base.energy);
    expect(loaded.money).toBe(base.money);
  });

  it('nová nastavení, paměť dne i deník projdou uložením beze změny a jen jednou', () => {
    const { reason: _, breakfasts: _old, ...entry } = summary;
    const full = { ...auto, prefs: { nature: 'worker', dailyCents: 30_000, renew: true },
      day: { x: 5, z: -7, at: 'food:pub:3', day: 20_000, meals: 3, visits: 1, ran: false, visited: ['orloj'], ticketUntilMs: 0, missed: 'bus:20000' },
      diary: [{ ...entry, workMs: 60_000, earnedCents: 500, spentCents: 3600, meters: 40, rides: 1, missedShift: true, track: [0, 0, 50, 60],
        events: [{ what: 'trip', place: 'work', fromMs: summary.fromMs, toMs: summary.toMs, complete: true, interrupted: false, meters: 40, moneyCents: -3600, lines: ['9'], stops: ['A', 'B'] }] }] };
    const loaded = sanitizeSave({ ...base, auto: full }, defaults)!;
    expect(loaded.auto).toEqual(full);
    expect(sanitizeSave(JSON.parse(JSON.stringify(loaded)), defaults)!.auto).toEqual(full);
    expect(sanitizeSave({ ...base, auto: { ...full, day: { ...full.day, meals: 99 } } }, defaults)!.auto?.day).toBeUndefined();
    expect(sanitizeSave({ ...base, auto: { ...full, prefs: { ...full.prefs, dailyCents: 1e9 } } }, defaults)!.auto?.enabled).toBe(false);
  });

  it('drops malformed optional auto data without discarding the rest of the save', () => {
    const loaded = sanitizeSave({ ...base, auto: { ...auto, diary: [{ ...summary, energyAfter: 900 }] } }, defaults);
    expect(loaded).not.toBeNull();
    expect(loaded?.auto).toBeUndefined();
    expect(loaded?.money).toBe(base.money);
    expect(loaded?.pos).toEqual(base.pos);
  });
});
