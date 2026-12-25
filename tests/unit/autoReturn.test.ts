import { describe, expect, it } from 'vitest';
import { calendarDay } from '../../src/activities/lodgingLogic';
import { AREA, FLATS } from '../../src/activities/flatLogic';
import { nextShifts, type Employment } from '../../src/activities/workPlan';
import { pragueInstant } from '../../src/auto/autoClock';
import { RESERVE_CENTS } from '../../src/auto/autoDay';
import { appendAutoDiary, MAX_EVENTS, MAX_TRACK, type AutoSaveState } from '../../src/auto/autoSave';
import { ABSENCE_LIMIT_MS, returnFromAbsence, type AutoWorld } from '../../src/auto/autoReturn';
import { SAVE_VERSION, sanitizeSave, type SaveData } from '../../src/save/Save';

const H = 3_600_000, monday = calendarDay(2027, 4, 12), at = (day: number, h: number) => pragueInstant(day, h * 3600);
const flat = FLATS[0];
const world: AutoWorld = {
  graph: { routeXZ: (x: number, z: number, tx: number, tz: number) => ({ length: Math.hypot(tx - x, tz - z), points: [x, z, tx, tz] }) } as unknown as AutoWorld['graph'],
  transit: { routes: [] }, food: { cafe: [[1, flat.x + 100, flat.z]], restaurant: [[2, flat.x, flat.z + 150]], pub: [], fast_food: [] },
};
const state: AutoSaveState = { version: 1, enabled: true, prefs: { nature: 'relaxed', dailyCents: 60_000, renew: false }, cursorMs: at(monday, 20), seed: 11, decision: 0,
  spentCents: 0, usedOpportunityIds: [], active: null, diary: [] };
const [y, m, d] = [2027, 4, 1];
const make = (o: Record<string, unknown> = {}): SaveData => sanitizeSave({ v: SAVE_VERSION, pos: [flat.x, flat.z], heading: 0, money: 9000,
  energy: { level: 60, at: at(monday, 20), rest: 'awake' }, time: { day: monday, seconds: 20 * 3600 }, savedAt: new Date(at(monday, 20)).toISOString(),
  flat: { id: flat.id, tenure: 'owned', month: y * 12 + m - 1, day: d, inside: true }, auto: state, ...o }, { pos: [0, 0], heading: 0, money: 1500 })!;

describe('návrat po nepřítomnosti', () => {
  it('bez souhlasu, při rozdělané činnosti nebo s hodinami zpět nic nepočítá', async () => {
    const later = at(monday + 1, 9);
    expect(await returnFromAbsence(make({ auto: undefined }), later, world)).toBeNull();
    expect(await returnFromAbsence(make({ auto: { ...state, enabled: false } }), later, world)).toBeNull();
    expect(await returnFromAbsence({ ...make(), walkingShift: {} }, later, world)).toBeNull();
    expect(await returnFromAbsence(make(), at(monday, 19), world)).toBeNull();
  });

  it('noc doma: osm hodin spánku, souhrn a posunutý čas; původní uložení se nemění', async () => {
    const save = make(), copy = structuredClone(save), now = at(monday + 1, 7);
    const back = (await returnFromAbsence(save, now, world))!;
    expect(save).toEqual(copy);
    expect(back.summary).toMatchObject({ fromMs: at(monday, 20), toMs: now, simulatedUntilMs: now, sleepMs: 8 * H });
    expect(back.save.energy).toMatchObject({ at: now, rest: 'awake' });
    expect(back.save.auto).toMatchObject({ cursorMs: now, unreadSummaryId: back.summary!.id });
    expect(back.save.flat?.inside).toBe(true);
    expect(back.save.pos).toEqual(save.pos);
    // stejné uložení a čas dají stejný výsledek, druhé zpracování nového uložení už nic nepřidá
    expect(await returnFromAbsence(save, now, world)).toEqual(back);
    expect(await returnFromAbsence(back.save, now, world)).toBeNull();
    // nové uložení projde kontrolou formátu beze ztráty
    expect(sanitizeSave(JSON.parse(JSON.stringify(back.save)), { pos: [0, 0], heading: 0, money: 0 })!.auto).toEqual(JSON.parse(JSON.stringify(back.save.auto)));
  });

  it('krátká nepřítomnost se dopočítá bez souhrnu', async () => {
    const back = (await returnFromAbsence(make(), at(monday, 20) + 10 * 60_000, world))!;
    expect(back.summary).toBeUndefined();
    expect(back.save.auto?.diary).toEqual([]);
    expect(back.save.auto?.cursorMs).toBe(at(monday, 20) + 10 * 60_000);
  });

  it('peníze sedí se souhrnem a mzda přijde jednou za každou odpracovanou směnu', async () => {
    const employment: Employment = { kind: 'bus', since: at(monday, 0), place: { x: flat.x + 900, z: flat.z } };
    const save = make(); save.jobs.employment = employment;
    const back = (await returnFromAbsence(save, at(monday + 4, 20), world))!, sum = back.summary!;
    expect(Math.round(back.save.money * 100)).toBe(900_000 + sum.earnedCents - sum.spentCents);
    expect(sum.earnedCents).toBe(4 * nextShifts(employment, at(monday + 1, 1), 1)[0].payCents);
    expect(sum.workMs).toBe(4 * 8.5 * H);
  });

  it('nesplatí za dluh, neprohloubí ho a nájem nechá stranou', async () => {
    const debt = (await returnFromAbsence(make({ money: -500 }), at(monday + 2, 20), world))!;
    expect(debt.save.money).toBe(-500);
    const rent = AREA * flat.rate, tenant = { id: flat.id, tenure: 'rent', month: y * 12 + m - 1, day: d, inside: true };
    const back = (await returnFromAbsence(make({ money: rent + 700, flat: tenant }), at(monday + 7, 20), world))!;
    expect(back.save.money).toBeGreaterThanOrEqual(rent + RESERVE_CENTS / 100);
    expect(back.summary!.spentCents).toBeGreaterThan(0);
  });

  it('po dvou týdnech postava přestane žít sama, dál jen plyne čas', async () => {
    const now = at(monday + 30, 12), back = (await returnFromAbsence(make({ money: 90_000 }), now, world))!;
    expect(back.summary!.simulatedUntilMs).toBe(at(monday, 20) + ABSENCE_LIMIT_MS);
    expect(back.save.energy.at).toBe(now);
    expect(back.summary!.track!.length).toBeLessThanOrEqual(MAX_TRACK);
  });

  it('deník drží podrobnosti jen u nejnovějších záznamů', async () => {
    const one = (await returnFromAbsence(make({ money: 90_000 }), at(monday + 14, 12), world))!.summary!;
    let s = state;
    for (let i = 0; i < 5; i++) s = appendAutoDiary(s, { ...one, id: `z${i}` });
    expect(s.diary.reduce((n, e) => n + e.events.length, 0)).toBeLessThanOrEqual(MAX_EVENTS);
    expect(s.diary.filter((e) => e.track)).toHaveLength(1);
    expect(s.diary[0].sleepMs).toBe(one.sleepMs);
  });
});
