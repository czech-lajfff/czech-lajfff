import { expect, it, vi } from 'vitest';
import { Economy } from '../../src/activities/Economy';
import { Trip } from '../../src/activities/Trip';
import { GameTime } from '../../src/core/GameTime';
import { Transit, type Car } from '../../src/transit/Transit';
import { Onboarding } from '../../src/ui/Onboarding';
import { ONBOARDING_STEPS } from '../../src/ui/onboardingLogic';

for (const step of ['controls', 'photo', 'bridge', 'tram', 'phone', 'ticket'] as const) {
  it('při jízdě pozastaví jen pěší pokyny a po výstupu vrátí stejný krok – ' + step, () => {
    const game = { canTravel: false, input: {}, law: {} };
    const state = { v: 1, done: ONBOARDING_STEPS.slice(0, ONBOARDING_STEPS.indexOf(step)) };
    const guide = Object.assign(Object.create(Onboarding.prototype), { game, state });
    expect(guide.covered).toBe(['controls', 'photo', 'bridge'].includes(step));
    game.canTravel = true;
    expect(guide.covered).toBe(false);
    expect(guide.state).toBe(state);
  });
}

it.each([
  { dwell: 6, clear: true, expected: 'wrongHere' },
  { dwell: 0, clear: true, expected: 'wrong' },
  { dwell: 0.3, clear: true, expected: 'wrong' },
  { dwell: 6, clear: false, expected: 'wrong' },
])('opačný směr: s dveřmi $dwell a volným výstupem $clear zobrazí $expected', ({ dwell, clear, expected }) => {
  const transitSys = {
    riding: { kind: 'tram', dwell, stoppedAt: 0, line: { variant: { stops: [{ name: 'Malostranské náměstí' }] } } },
    willServeStop: () => false,
    canGetOff: Transit.prototype.canGetOff,
    exitSpot: () => clear ? { spot: {} } : null,
  };
  const game = { transitSys, trip: { state: { done: [] } } };
  const state = { v: 1, done: ONBOARDING_STEPS.slice(0, ONBOARDING_STEPS.indexOf('tram')) };
  const guide = Object.assign(Object.create(Onboarding.prototype), { enabled: true, game, state });
  expect(guide.readTramHint()).toBe(expected);
});

it.each([
  { name: 'Hellichova', from: 1, interruption: null, counts: false },
  { name: 'Malostranské náměstí', from: 0, interruption: null, counts: true },
  { name: 'přeskočená zastávka', from: 0, interruption: 'skip', counts: false },
  { name: 'obnova uložení', from: 0, interruption: 'load', counts: false },
])('průvodce i Výlet vyhodnotí stejně: $name', ({ from, interruption, counts }) => {
  const hud = { notify: vi.fn() };
  const trip = new Trip({
    economy: new Economy(hud, new GameTime()), hud,
    player: { pos: { x: 0, y: 0, z: 0 }, godMode: false, swimming: false },
    photo: { taken: new Set<string>() }, canTravel: () => false,
    getWaypoint: () => null, setWaypoint: () => {},
  });
  const done = ['orloj', 'ticket', 'bridge'];
  trip.load({ done });
  const stops = [
    { name: 'Malostranské náměstí', x: -1210.9, z: -51.4 },
    { name: 'Hellichova', x: -1208, z: 300 },
    { name: 'Újezd', x: -1203.3, z: 647.7 },
  ];
  const car = {
    kind: 'tram', s: from * 350, dwell: 6, stoppedAt: from, next: from + 1,
    line: { variant: { stops } },
  } as unknown as Car;
  const transitSys = {
    riding: car, canGetOff: Transit.prototype.canGetOff, exitSpot: () => ({ spot: {} }),
    willServeStop: (_car: Car, name: string, matches?: (index: number) => boolean) =>
      stops.some((stop, i) => i >= car.next && stop.name === name && (!matches || matches(i))),
  };
  const state = { v: 1, done: ONBOARDING_STEPS.slice(0, ONBOARDING_STEPS.indexOf('tram')) };
  const guide = Object.assign(Object.create(Onboarding.prototype), { enabled: true, game: { transitSys, trip }, state });
  trip.onRide(car);
  expect(guide.readTramHint()).toBe(from === 0 ? 'riding' : 'invalid');

  car.dwell = 0;
  if (interruption === 'skip') { car.s += 350; trip.update(1 / 60); }
  if (interruption === 'load') {
    trip.load(JSON.parse(JSON.stringify(trip.serialize())));
    expect(trip.state.done).toEqual(done);
  }
  expect(guide.readTramHint()).toBe(counts ? 'riding' : 'invalid');

  while (car.s < 700) { car.s++; trip.update(0.1); }
  Object.assign(car, { dwell: 6, stoppedAt: 2, next: 3 });
  expect(guide.readTramHint()).toBe(counts ? 'exit' : 'invalid');
  if (counts) {
    car.dwell = 0;
    expect(guide.readTramHint()).toBe('invalid');
    car.dwell = 6;
  }
  trip.onRide(null);
  expect(trip.state.done.includes('tram')).toBe(counts);
});
