import { describe, expect, it } from 'vitest';
import {
  addUtcMonths, apologyAccepted, courtVerdict, createCustodyCase, decideCustodyCase, EMPTY_CUSTODY_STATE, expireCustodyState,
  isClean, MAX_WORK_SHARE, postalFine, priorBrawls, PRISON_MS, readCustodyState, shortenTerm, type CustodyState,
} from './custodyLogic';

const T = Date.UTC(2026, 11, 23, 12), DAY = 86_400_000;
const brawl = { wantedLevel: 2, severity: 'ordinary', role: 'initiator', offence: 'brawl' } as const;
const fined = (state: CustodyState, at: number): CustodyState => decideCustodyCase({ ...state, active: createCustodyCase(brawl, state, at) }, 'fine', at, 2500);
const court = (state: CustodyState, at: number): CustodyState => ({ ...state, active: { ...createCustodyCase({ ...brawl, wantedLevel: 4, severity: 'serious' }, state, at), stage: 'decision' } });

describe('od domluvy k vězení', () => {
  it('rvačka v podmínce jde před soud a do vězení, závod ani obrana ne', () => {
    const state = decideCustodyCase(court(EMPTY_CUSTODY_STATE, T), 'probation', T), later = T + 30 * DAY;
    const next = createCustodyCase(brawl, state, later);
    expect(next).toMatchObject({ stage: 'transporting', disposition: 'court' });
    expect(courtVerdict({ ...state, active: next }, later)).toBe('prison');
    expect(createCustodyCase({ ...brawl, role: 'defender' }, state, later).disposition).not.toBe('court');
    expect(createCustodyCase({ ...brawl, offence: 'race', wantedLevel: 4, severity: 'serious' }, state, later)).toMatchObject({ stage: 'transporting', disposition: 'hearing' });
  });
  it('první rvačka končí na ulici, třetí za rok u soudu', () => {
    const once = fined(EMPTY_CUSTODY_STATE, T), twice = fined(once, T + DAY);
    expect(createCustodyCase(brawl, EMPTY_CUSTODY_STATE, T)).toMatchObject({ stage: 'street', disposition: 'fine' });
    expect(createCustodyCase(brawl, once, T + DAY)).toMatchObject({ stage: 'street', disposition: 'hearing' });
    expect(createCustodyCase(brawl, twice, T + 2 * DAY)).toMatchObject({ stage: 'transporting', disposition: 'court' });
    expect(createCustodyCase({ ...brawl, role: 'defender' }, twice, T + 2 * DAY).stage).toBe('street');
    expect(priorBrawls(twice, T + 400 * DAY)).toBe(0);
  });
  it('první odsouzení je podmínka, skutek ve zkušební době znamená vězení', () => {
    const first = court(EMPTY_CUSTODY_STATE, T);
    expect(courtVerdict(first, T)).toBe('probation');
    const probation = decideCustodyCase(first, 'probation', T);
    expect(probation.probationUntil).toBe(addUtcMonths(T, 12));
    expect(courtVerdict(probation, T + 30 * DAY)).toBe('prison');
    const prison = decideCustodyCase(court(probation, T + 30 * DAY), 'prison', T + 30 * DAY);
    expect(prison.active).toMatchObject({ stage: 'prison', releaseAt: T + 30 * DAY + PRISON_MS });
    expect(readCustodyState(JSON.parse(JSON.stringify(prison)))).toEqual(prison);
    expect(expireCustodyState(prison, T + 30 * DAY + PRISON_MS - 1).active?.stage).toBe('prison');
    expect(expireCustodyState(prison, T + 30 * DAY + PRISON_MS).active).toBeNull();
  });
  it('osvědčení v podmínce záznam zahladí, vězení zůstává tři roky', () => {
    const probation = decideCustodyCase(court(EMPTY_CUSTODY_STATE, T), 'probation', T);
    expect(isClean(probation, T + DAY)).toBe(false);
    const later = addUtcMonths(T, 12), served = expireCustodyState(probation, later);
    expect(served.probationUntil).toBeUndefined();
    expect(served.entries).toEqual([]);
    expect(isClean(served, later)).toBe(true);
    const prison = decideCustodyCase(court(EMPTY_CUSTODY_STATE, T), 'prison', T);
    expect(isClean(expireCustodyState(prison, addUtcMonths(T, 13)), addUtcMonths(T, 13))).toBe(false);
    expect(isClean(expireCustodyState(prison, addUtcMonths(T, 36)), addUtcMonths(T, 36))).toBe(true);
  });
  it('práce zkrátí dobu nejvýš o stanovený podíl', () => {
    let state = decideCustodyCase(court(EMPTY_CUSTODY_STATE, T), 'prison', T);
    for (let i = 0; i < 5; i++) state = shortenTerm(state, PRISON_MS * 0.2, T + 1000);
    expect(state.active!.releaseAt).toBe(T + PRISON_MS * (1 - MAX_WORK_SHARE));
    expect(shortenTerm(EMPTY_CUSTODY_STATE, 1000, T)).toBe(EMPTY_CUSTODY_STATE);
  });
  it('omluva pomáhá víc výmluvnému, po útěku a při opakování nepomůže', () => {
    const cases = Array.from({ length: 200 }, (_, i) => ({ id: `incident-${i}`, repeated: false }));
    const share = (speech: number) => cases.filter(c => apologyAccepted(c, speech)).length / cases.length;
    expect(share(1)).toBeGreaterThan(share(0) + 0.3);
    expect(apologyAccepted({ id: 'incident-1', repeated: true }, 1)).toBe(false);
    expect(apologyAccepted({ id: 'incident-1', repeated: false, fled: true }, 1)).toBe(false);
  });
  it('pokuta poštou se zapíše a počítá jako předchozí rvačka', () => {
    const state = postalFine(EMPTY_CUSTODY_STATE, 'brawl', 5000, T);
    expect(priorBrawls(state, T + DAY)).toBe(1);
    expect(isClean(state, T + DAY)).toBe(false);
  });
  it('starý záznam bez nových polí zůstane beze změny', () => {
    const old = { v: 1 as const, revision: 2, recordUntil: T, active: null, communityServiceDue: false };
    expect(readCustodyState(old)).toEqual(old);
  });
});
