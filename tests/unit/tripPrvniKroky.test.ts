import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Economy } from '../../src/activities/Economy';
import { Trip } from '../../src/activities/Trip';
import { tripTramServices, type TripTransitLine } from '../../src/activities/tripLogic';
import { GameTime } from '../../src/core/GameTime';
import { setLanguage, setTouchUi } from '../../src/i18n';
import { stopDirection } from '../../src/transit/Transit';

const M = { name: 'Malostranské náměstí', x: -1210.9, z: -51.4 };
const J = { name: 'Pražské Jezulátko', x: -1208.0, z: 300.0 };
const U = { name: 'Újezd', x: -1203.3, z: 647.7 };
const MAL = { name: 'Malostranská', x: -1207.7, z: -300.0 };

function makeTrip(transit?: () => readonly TripTransitLine[], guide = false) {
  const hud = { notify: vi.fn() };
  let wp: unknown = null;
  const trip = new Trip({
    economy: new Economy(hud, new GameTime()),
    hud,
    player: { pos: { x: 0, y: 0, z: 0 }, godMode: false, swimming: false },
    photo: { taken: new Set() },
    canTravel: () => true,
    getWaypoint: () => wp as never,
    setWaypoint: (next) => { wp = next; },
    transit, guideShown: () => guide,
  });
  return { trip, hud, getWp: () => wp };
}

afterEach(() => {
  setTouchUi(false);
  setLanguage('cs');
});

describe('tripTramServices', () => {
  it('vybere aktivní tramvajové linky na Újezd bez duplicit a opačného směru', () => {
    const lines: TripTransitLine[] = [
      { kind: 'tram', short: '22', headsign: 'Zahradní Město', stops: [M, J, U], active: true },
      { kind: 'tram', short: '12', headsign: 'Sídliště Barrandov', stops: [M, J, U], active: true },
      { kind: 'tram', short: '15', headsign: 'Sídliště Barrandov', stops: [M, J, U], active: true },
      { kind: 'tram', short: '22', headsign: 'Bílá Hora', stops: [U, J, M, MAL], active: true },
      { kind: 'tram', short: '97', headsign: 'Nádraží Hostivař', night: true, stops: [M, J, U], active: false },
      { kind: 'bus', short: '194', headsign: 'Florenc', stops: [M, J, U], active: true },
    ];
    expect(tripTramServices(lines)).toEqual({
      lines: ['12', '15', '22'],
      headsigns: ['Sídliště Barrandov', 'Zahradní Město'],
      groups: [
        { headsign: 'Sídliště Barrandov', lines: ['12', '15'] },
        { headsign: 'Zahradní Město', lines: ['22'] },
      ],
    });
  });

  it('bez aktivních linek upřednostní denní, jinak noční, a bez shody vrátí null', () => {
    const nightOnly: TripTransitLine[] = [
      { kind: 'tram', short: '97', headsign: 'Nádraží Hostivař', night: true, stops: [M, J, U], active: false },
    ];
    expect(tripTramServices(nightOnly)).toEqual({
      lines: ['97'],
      headsigns: ['Nádraží Hostivař'],
      groups: [{ headsign: 'Nádraží Hostivař', lines: ['97'] }],
    });
    expect(tripTramServices([])).toBeNull();
    const withDay: TripTransitLine[] = [
      ...nightOnly,
      { kind: 'tram', short: '20', headsign: 'Sídliště Modřany', night: false, stops: [M, J, U], active: false },
    ];
    expect(tripTramServices(withDay)).toEqual({
      lines: ['20'],
      headsigns: ['Sídliště Modřany'],
      groups: [{ headsign: 'Sídliště Modřany', lines: ['20'] }],
    });
  });
});

describe('Trip.page', () => {
  it('příchod na zastávku patří jen k vlastnímu cíli tramvaje', () => {
    const { trip, getWp } = makeTrip();
    trip.load({ done: ['ticket', 'orloj', 'bridge'] });
    trip.guide();
    const point = getWp() as Parameters<Trip['stopArrivalRadius']>[0];
    expect(trip.stopArrivalRadius(point)).toBe(0);
    expect(trip.stopArrivalRadius({ ...point })).toBeUndefined();
    trip.load({ done: ['ticket', 'orloj'] });
    trip.guide();
    expect(trip.stopArrivalRadius(getWp() as typeof point)).toBeUndefined();
  });


  it('má tlačítko navigace před seznamem kroků a ukazuje linky z jízdního řádu (cs/en)', () => {
    const lines: TripTransitLine[] = [
      { kind: 'tram', short: '20', headsign: 'Sídliště Modřany', stops: [M, J, U], active: true },
      { kind: 'tram', short: '12', headsign: 'Sídliště Barrandov', stops: [M, J, U], active: true },
    ];
    const { trip, getWp } = makeTrip(() => lines);
    expect(trip.tramLines).toEqual(['12', '20']);
    trip.load({ done: ['ticket'] });
    for (const [lang, expected] of [
      ['cs', 'Jeď tramvají 12, 20 z Malostranského náměstí na Újezd'],
      ['en', 'Take tram 12, 20 from Malostranské náměstí to Újezd'],
    ] as const) {
      setLanguage(lang);
      const html = trip.page()[1];
      const navAt = html.indexOf('data-a="trip-nav"');
      const rowAt = html.indexOf('<div class="row');
      expect(navAt).toBeGreaterThan(-1);
      expect(navAt).toBeLessThan(rowAt);
      expect(html).toContain(expected);
      expect(html).toContain('12 → Sídliště Barrandov · 20 → Sídliště Modřany');
    }
    expect(trip.act('trip-nav')).toBe(true);
    expect(getWp()).not.toBeNull();
  });

  it('bez dat z Transit použije původní obecný text kroku tramvaje', () => {
    const { trip } = makeTrip(() => []);
    expect(trip.tramLines).toBeUndefined();
    expect(trip.page()[1]).toContain('Jeď tramvají z Malostranského náměstí na Újezd');
  });
});

describe('stopDirection', () => {
  it('vrátí unikátní následující zastávky bez konečných', () => {
    const calls = [
      { line: { variant: { stops: [M, J, U] } }, i: 0 },
      { line: { variant: { stops: [M, J, U] } }, i: 0 },
      { line: { variant: { stops: [M, MAL] } }, i: 1 },
      { line: { variant: { stops: [M, MAL] } }, i: 0 },
    ] as unknown as Parameters<typeof stopDirection>[0];
    expect(stopDirection(calls)).toEqual(['Pražské Jezulátko', 'Malostranská']);
  });
});

describe('CSS prvních kroků na telefonu', () => {
  it('nechá panel navigace viditelný vedle karty průvodce a posune oznámení pod něj', () => {
    const style = readFileSync(resolve('src/ui/style.css'), 'utf8');
    const hud = readFileSync(resolve('src/ui/hud.css'), 'utf8');
    const phone = readFileSync(resolve('src/ui/phone.css'), 'utf8');
    expect(style).not.toContain('body.touch #hud:has(#first-start:not([hidden])) :is(#hud-mission, #nav-panel) { display: none; }');
    expect(style).toContain('body.touch #hud:has(#first-start:not([hidden])) #hud-mission { display: none; }');
    expect(style).toContain('top: max(228px, var(--stack) + var(--prompt-h, 0px) + var(--nav-h, 0px));');
    expect(hud).toContain('top: max(324px, var(--vitals-top) + var(--vitals-h, 0px), var(--stack) + var(--prompt-h, 0px) + var(--nav-h, 0px));');
    expect(phone).toContain('#phone .trip-nav');
  });
});

it.each(['cs', 'en'] as const)('Výlet otevře Jízdenky přímo, jen dokud chybí jízdenka (%s)', lang => {
  setLanguage(lang);
  setTouchUi(true);
  const { trip } = makeTrip();
  trip.load({ done: ['orloj'] });
  const html = trip.page()[1];
  expect(html).toContain(`data-a="tickets">${lang === 'cs' ? 'Jízdenky PID' : 'PID tickets'}</button>`);
  expect(html.indexOf('data-a="tickets"')).toBeLessThan(html.indexOf('class="row'));
  trip.load({ done: ['orloj', 'ticket'] });
  expect(trip.page()[1]).not.toContain('data-a="tickets"');
  expect(trip.page()[1]).toContain('data-a="trip-nav"');
});

it.each([['cs', 'Hotovo: Újezd'], ['en', 'Done: Újezd']] as const)('potvrdí jízdu jen jednou bez opakování zadání (%s)', (lang, text) => {
  setLanguage(lang);
  const { trip, hud } = makeTrip(undefined, true);
  trip.load({ done: ['ticket', 'orloj', 'bridge'] });
  trip.complete('tram');
  trip.complete('tram');
  expect(hud.notify.mock.calls.filter(([message]) => message === text)).toHaveLength(1);
});

it('automatická navigace naváže jen po splnění aktuálního kroku a respektuje vlastní cíl i jeho zrušení', () => {
  const hud = { notify: vi.fn() };
  let active: import('../../src/activities/Activities').Waypoint | null = null;
  const setWaypoint = vi.fn((point: typeof active) => { active = point; });
  const guideShown = vi.fn(() => true);
  const trip = new Trip({
    economy: new Economy(hud, new GameTime()), hud,
    player: { pos: { x: 0, y: 0, z: 0 }, godMode: false, swimming: false },
    photo: { taken: new Set<string>() }, canTravel: () => false,
    getWaypoint: () => active, setWaypoint, guideShown,
  });
  trip.load({ done: ['orloj'] });
  trip.complete('petrin');
  expect(setWaypoint).not.toHaveBeenCalled();
  trip.complete('ticket');
  expect(active).toMatchObject({ label: 'Karlův most' });
  expect(trip.serialize()).toMatchObject({ guided: true, autoGuided: true });
  const personal = { x: 0, z: 1, label: 'Domů' };
  active = personal;
  trip.complete('bridge');
  expect(active).toBe(personal);
  active = null;
  const saved = trip.serialize();
  expect(saved).toMatchObject({ navigationOff: true });
  trip.load(saved);
  trip.complete('tram');
  expect(active).toBeNull();

  trip.guide();
  expect(active).toMatchObject({ label: 'Lanovka Újezd' });
  active = null;
  trip.complete('funicular');
  expect(active).toBeNull();

  trip.load({ done: ['orloj'] });
  trip.complete('ticket');
  expect(active).toMatchObject({ label: 'Karlův most' });
  guideShown.mockReturnValue(false);
  trip.update(0.5);
  expect(active).toBeNull();
  trip.complete('bridge');
  expect(active).toBeNull();
});
