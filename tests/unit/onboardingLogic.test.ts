import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { TransitData } from '../../src/data/types';
import { metroOpen } from '../../src/transit/schedule';
import {
  advanceOnboarding, completeOnboardingStep, currentOnboardingStep, initialOnboarding,
  closedNow, needsClockDirections, nightStartHelp, ONBOARDING_STEPS, ONBOARDING_TRIP_STEPS, reopenOnboarding, sanitizeOnboarding,
  skipOnboarding, type OnboardingFacts,
} from '../../src/ui/onboardingLogic';

const releasedTransit = JSON.parse(
  readFileSync(new URL('../../public/data/transit.json', import.meta.url), 'utf8'),
) as TransitData;
const releasedRoutes = releasedTransit.routes;
const metro = metroOpen(releasedTransit, 0);
const firstMetro = metro.first;
const lastMetro = metro.last;
const lastMetroDeparture = Math.max(...releasedRoutes
  .filter((r) => r.mode === 'metro')
  .flatMap((r) => r.variants.map((v) => v.span?.[1] ?? 0)));
const H = 3600;
const secondsAt = (h: number, m: number, s = 0) => h * H + m * 60 + s;

const emptyTrip = (done: OnboardingFacts['trip']['done'] = []) => ({ done });

function facts(overrides: Partial<OnboardingFacts> = {}): OnboardingFacts {
  return { moved: false, phoneOpened: false, tripOpened: false, trip: emptyTrip(), saved: false, ...overrides };
}

describe('průvodce prvním spuštěním', () => {
  it('nový hráč začíná ovládáním, pokračující už má průvodce splněného', () => {
    const fresh = initialOnboarding(false);
    expect(currentOnboardingStep(fresh)).toBe('controls');
    expect(ONBOARDING_STEPS).toEqual(['controls', 'photo', 'phone', 'trip', 'ticket', 'bridge', 'tram', 'save']);
    const saved = initialOnboarding(true);
    expect(saved.done).toEqual([...ONBOARDING_STEPS]);
    expect(currentOnboardingStep(saved)).toBeNull();
  });

  it('postupuje od ovládání přes orloj, telefon a Výlet k uložení', () => {
    let s = initialOnboarding(false);
    expect(currentOnboardingStep(s)).toBe('controls');
    s = advanceOnboarding(s, facts({ moved: true }));
    expect(currentOnboardingStep(s)).toBe('photo');
    s = advanceOnboarding(s, facts({ moved: true, trip: emptyTrip(['orloj']) }));
    expect(currentOnboardingStep(s)).toBe('phone');
    s = advanceOnboarding(s, facts({ moved: true, phoneOpened: true, trip: emptyTrip(['orloj']) }));
    expect(currentOnboardingStep(s)).toBe('trip');
    s = advanceOnboarding(s, facts({ moved: true, phoneOpened: true, tripOpened: true, trip: emptyTrip(['orloj']) }));
    expect(currentOnboardingStep(s)).toBe('ticket');
    s = advanceOnboarding(s, facts({ moved: true, phoneOpened: true, tripOpened: true, trip: emptyTrip(['ticket', 'orloj']) }));
    expect(currentOnboardingStep(s)).toBe('bridge');
    s = advanceOnboarding(s, facts({ moved: true, phoneOpened: true, tripOpened: true, trip: emptyTrip(['ticket', 'orloj', 'bridge']) }));
    expect(currentOnboardingStep(s)).toBe('tram');
    s = advanceOnboarding(s, facts({ trip: emptyTrip(['ticket', 'orloj', 'bridge', 'tram']) }));
    expect(currentOnboardingStep(s)).toBe('save');
    s = advanceOnboarding(s, facts({ moved: true, phoneOpened: true, tripOpened: true, trip: emptyTrip(['ticket', 'orloj', 'bridge', 'tram']), saved: true }));
    expect(currentOnboardingStep(s)).toBeNull();
  });

  it('uložení před mostem ani po něm nepřeskočí tramvaj, ani po načtení', () => {
    const advance = (s: ReturnType<typeof initialOnboarding>, trip: ReturnType<typeof emptyTrip>) => advanceOnboarding(s, facts({ phoneOpened: true, trip }));
    const first = advance(initialOnboarding(false), emptyTrip(['ticket', 'orloj', 'save']));
    expect(currentOnboardingStep(first)).toBe('bridge');
    for (const state of [first, initialOnboarding(false)]) {
      const waiting = advance(state, emptyTrip(['ticket', 'orloj', 'bridge', 'save']));
      expect(currentOnboardingStep(waiting)).toBe('tram');
      const loaded = sanitizeOnboarding(waiting);
      expect(currentOnboardingStep(loaded)).toBe('tram');
      expect(currentOnboardingStep(advance(loaded, emptyTrip(['ticket', 'orloj', 'bridge', 'tram', 'save'])))).toBeNull();
    }
  });

  it('splnění mimo pořadí počká na předchozí krok a nezmění už hotové', () => {
    const first = advanceOnboarding(initialOnboarding(false), facts({ moved: true, phoneOpened: true, tripOpened: true, trip: emptyTrip(['orloj']) }));
    expect(currentOnboardingStep(first)).toBe('ticket');
    expect(first.done).toContain('photo');
    const afterTicket = advanceOnboarding(first, facts({ moved: true, phoneOpened: true, tripOpened: true, trip: emptyTrip(['ticket', 'orloj']) }));
    expect(currentOnboardingStep(afterTicket)).toBe('bridge');
    expect(advanceOnboarding(afterTicket, facts({ moved: true, phoneOpened: true, tripOpened: true, trip: emptyTrip(['ticket', 'orloj']) }))).toBe(afterTicket);
  });

  it('přeskočení zastaví postup, znovuotevření vrátí první nesplněný krok', () => {
    let s = advanceOnboarding(initialOnboarding(false), facts({ moved: true, phoneOpened: true }));
    expect(currentOnboardingStep(s)).toBe('photo');
    s = skipOnboarding(s);
    expect(s.skipped).toBe(true);
    expect(currentOnboardingStep(s)).toBeNull();
    expect(advanceOnboarding(s, facts({ moved: true, phoneOpened: true, tripOpened: true }))).toBe(s);
    s = reopenOnboarding(s);
    expect(s.skipped).toBe(false);
    expect(currentOnboardingStep(s)).toBe('photo');
  });

  it('po dokončení celého průvodce ho znovuotevření spustí od ovládání', () => {
    const done = initialOnboarding(true);
    expect(reopenOnboarding(done)).toMatchObject({ skipped: false, done: [] });
    expect(reopenOnboarding(initialOnboarding(false))).toEqual(initialOnboarding(false));
  });

  it('samostatné potvrzení kroku neporuší pořadí a přeskočený stav ignoruje', () => {
    let s = completeOnboardingStep(initialOnboarding(false), 'controls');
    expect(currentOnboardingStep(s)).toBe('photo');
    expect(completeOnboardingStep(s, 'controls')).toBe(s);
    const skipped = skipOnboarding(s);
    expect(completeOnboardingStep(skipped, 'phone')).toBe(skipped);
  });

  it('načtení stavu zahodí neznámé, duplicitní a poškozené položky', () => {
    expect(sanitizeOnboarding(null)).toEqual({ v: 1, skipped: false, done: [] });
    expect(sanitizeOnboarding({ v: 2, done: ['controls'] })).toEqual({ v: 1, skipped: false, done: [] });
    expect(sanitizeOnboarding({ v: 1, skipped: 'yes', done: ['save', 'nic', 'controls', 'save', 3] }))
      .toEqual({ v: 1, skipped: false, done: ['controls', 'save'] });
    expect(sanitizeOnboarding({ v: 1, skipped: true, done: 'x' })).toEqual({ v: 1, skipped: true, done: [] });
  });

  it('rozpracovaný průvodce uložený ve starém pořadí pokračuje prvním nesplněným krokem', () => {
    const load = (done: string[]) => currentOnboardingStep(sanitizeOnboarding({ v: 1, skipped: false, done }));
    expect(load(['controls', 'phone'])).toBe('photo');
    expect(load(['controls', 'phone', 'trip', 'ticket'])).toBe('photo');
    expect(load(['controls', 'phone', 'trip', 'ticket', 'photo'])).toBe('bridge');
    expect(load(['controls', 'phone', 'trip', 'ticket', 'photo', 'bridge', 'save'])).toBeNull();
  });

  it('mapování kroků průvodce na Výlet drží první čtyři kroky zlaté cesty', () => {
    expect(ONBOARDING_TRIP_STEPS).toEqual({ ticket: 'ticket', photo: 'orloj', bridge: 'bridge', tram: 'tram' });
    const s = advanceOnboarding(initialOnboarding(false), facts({ moved: true, phoneOpened: true, tripOpened: true, trip: emptyTrip(['ticket', 'orloj', 'bridge']) }));
    expect(s.done).toEqual(['controls', 'photo', 'phone', 'trip', 'ticket', 'bridge']);
  });
});

describe('noční start ve skutečném čase', () => {
  const summer = { y: 2026, m: 6, d: 15, wd: 1 };

  it('v noci mimo provoz metra je zavřené metro, Zoo i muzea', () => {
    expect(nightStartHelp(summer, 2 * 3600)).toEqual({ night: true, closed: ['metro', 'zoo', 'museums'], allClosed: true });
    expect(nightStartHelp(summer, 4.4 * 3600)).toMatchObject({ night: true, allClosed: true });
  });

  it('ve dne je otevřeno, večer jen Zoo a muzea zavřené', () => {
    expect(nightStartHelp(summer, 12 * 3600)).toEqual({ night: false, closed: [], allClosed: false });
    expect(nightStartHelp(summer, 22 * 3600)).toEqual({ night: false, closed: ['zoo', 'museums'], allClosed: false });
  });

  it('řádek o zavřených místech během dne zmizí a s nocí se vrátí', () => {
    expect(closedNow(summer, 4 * 3600)).toEqual(['metro', 'zoo', 'museums']);
    expect(closedNow(summer, 4.7 * 3600)).toEqual(['metro', 'zoo', 'museums']);
    for (const hour of [4.75, 9, 14, 15, 22]) expect(closedNow(summer, hour * 3600)).toEqual([]);
    expect(closedNow(summer, 1 * 3600)).toEqual(['metro', 'zoo', 'museums']);
  });

  it('jízdní řád metra rozhoduje i mimo noční okno PID, nečitelný čas spadne na půlnoc', () => {
    const routes = [{ mode: 'metro', variants: [{ span: [5 * 3600, 23 * 3600], runSec: 0 }] }] as unknown as TransitData['routes'];
    expect(nightStartHelp(summer, 4.8 * 3600, routes).closed).toContain('metro');
    expect(nightStartHelp(summer, 12 * 3600, routes).closed).not.toContain('metro');
    expect(nightStartHelp(summer, Number.NaN)).toEqual({ night: true, closed: ['zoo', 'museums'], allClosed: false });
  });

  it('bez dat o jízdním řádu počítá záložní otevření metra až od 4:45, ne od 4:30', () => {
    const at = (h: number, m: number, s = 0) => h * 3600 + m * 60 + s;
    expect(nightStartHelp(summer, at(4, 30)).closed).toContain('metro');
    expect(nightStartHelp(summer, at(4, 35)).closed).toContain('metro');
    expect(nightStartHelp(summer, at(4, 44, 59)).closed).toContain('metro');
    expect(nightStartHelp(summer, at(4, 45)).closed).not.toContain('metro');
  });

  it('podle vydaného transit.json je v 00:10 metro otevřené do 00:24:30', () => {
    expect(firstMetro).toBe(secondsAt(4, 40));
    expect(lastMetroDeparture).toBe(secondsAt(23, 59, 10));
    expect(lastMetro).toBe(24 * H + secondsAt(0, 24, 30));
    expect(metroOpen(releasedTransit, secondsAt(0, 10))).toMatchObject({
      open: true, first: firstMetro, last: lastMetro,
    });
    const saturdayAfterFriday = { y: 2026, m: 12, d: 12, wd: 6 };
    // Karta průvodce musí i v rámci téže noci změnit seznam až po dojezdu.
    expect(closedNow(saturdayAfterFriday, secondsAt(0, 10), releasedRoutes)).toEqual(['zoo', 'museums']);
    expect(closedNow(saturdayAfterFriday, secondsAt(0, 24, 31), releasedRoutes)).toEqual(['metro', 'zoo', 'museums']);
    expect(nightStartHelp(saturdayAfterFriday, secondsAt(0, 10), releasedRoutes)).toMatchObject({
      night: true, closed: ['zoo', 'museums'], allClosed: false,
    });
  });

  it.each([
    ['všední den', { y: 2026, m: 12, d: 9, wd: 3 }],
    ['pátek', { y: 2026, m: 12, d: 11, wd: 5 }],
    ['sobota po páteční noci', { y: 2026, m: 12, d: 12, wd: 6 }],
  ])('podle vydaného transit.json hlídá hranice metra (%s)', (_, day) => {
    const cases: [string, number, boolean][] = [
      ['těsně před prvním ranním vlakem', firstMetro - 1, true],
      ['po prvním ranním vlaku', firstMetro + 1, false],
      ['těsně před odjezdem posledního vlaku', lastMetroDeparture - 1, false],
      ['po odjezdu posledního vlaku, vlak ještě dojíždí', lastMetroDeparture + 1, false],
      ['v 00:10 během dojezdu posledního vlaku', secondsAt(0, 10), false],
      ['těsně před koncem dojezdu posledního vlaku', lastMetro - 1, false],
      ['těsně po konci dojezdu posledního vlaku', lastMetro + 1, true],
    ];
    for (const [label, seconds, closed] of cases) {
      const help = nightStartHelp(day, seconds, releasedRoutes);
      expect(help.closed.includes('metro'), `${label} (${seconds} s)`).toBe(closed);
      expect(help.closed.includes('metro'), `${label}: shoda s metroOpen`).toBe(!metroOpen(releasedTransit, seconds).open);
    }
  });

  it('Zoo a muzea používají skutečnou herní otevírací dobu včetně sezóny a svátků', () => {
    const july = { y: 2026, m: 7, d: 15, wd: 3 };
    expect(nightStartHelp(july, secondsAt(18, 59), releasedRoutes).closed).not.toContain('zoo');
    expect(nightStartHelp(july, secondsAt(19, 0), releasedRoutes).closed).toContain('zoo');
    const christmasEve = { y: 2026, m: 12, d: 24, wd: 4 };
    expect(nightStartHelp(christmasEve, secondsAt(13, 59), releasedRoutes).closed).not.toContain('zoo');
    expect(nightStartHelp(christmasEve, secondsAt(14, 0), releasedRoutes).closed).toContain('zoo');
    expect(nightStartHelp(christmasEve, secondsAt(12, 0), releasedRoutes).closed).toContain('museums');
    expect(nightStartHelp(summer, secondsAt(17, 59), releasedRoutes).closed).not.toContain('museums');
    expect(nightStartHelp(summer, secondsAt(18, 0), releasedRoutes).closed).toContain('museums');
  });

  it('zima: Zoo i muzea jsou večer zavřené, v poledne otevřené', () => {
    const winter = { y: 2026, m: 12, d: 5, wd: 6 };
    expect(nightStartHelp(winter, 12 * 3600).closed).toEqual([]);
    expect(nightStartHelp(winter, 17 * 3600).closed).toEqual(['zoo']);
    expect(nightStartHelp(winter, 19 * 3600).closed).toEqual(['zoo', 'museums']);
  });
  it('25. 12. 2026 v 00:01 se nápověda o metru shoduje s dialogem (vydaný transit.json)', () => {
    const christmas = { y: 2026, m: 12, d: 25, wd: 5 };
    const date = new Date(2026, 11, 25, 12);
    const sec = secondsAt(0, 1);
    expect(metroOpen(releasedTransit, sec, date).open).toBe(true);
    expect(nightStartHelp(christmas, sec, releasedRoutes).closed).not.toContain('metro');
  });
  it('na Nový rok 2027 po půlnoci nehlásí metro jako zavřené, po 2:30 ano (vydaný transit.json)', () => {
    const newYear = { y: 2027, m: 1, d: 1, wd: 5 };
    expect(nightStartHelp(newYear, 1.25 * 3600, releasedRoutes).closed).not.toContain('metro');
    expect(nightStartHelp(newYear, 2.5 * 3600 + 60, releasedRoutes).closed).toContain('metro');
  });
});

it('odchod od orloje mění jen pokyn u fotky, po návratu je opět vidět spoušť', () => {
  const clock = [10, 20] as const;
  const far = { x: 90, z: 81 };
  expect(needsClockDirections('photo', far, clock)).toBe(true);
  expect(needsClockDirections('photo', { x: 90, z: 80 }, clock)).toBe(false);
  expect(needsClockDirections('photo', { x: 10, z: 20 }, clock)).toBe(false);
  expect(needsClockDirections('bridge', far, clock)).toBe(false);
  expect(needsClockDirections(null, far, clock)).toBe(false);
});
