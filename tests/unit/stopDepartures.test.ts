import { readFileSync } from 'node:fs';
import type { TransitData } from '../../src/data/types';
import { afterEach, expect, it, vi } from 'vitest';
import { setLanguage } from '../../src/i18n';
import { StopDepartures, stopDepartures } from '../../src/ui/stopDepartures';

afterEach(() => setLanguage('cs'));

function fixture() {
  const calls = ['22', '9', '17'].map(short => ({
    line: { route: { mode: 'tram', short }, variant: { stops: [{}, {}, {}], headsign: 'Směr ' + short, headwaySec: 60 }, stopS: [0, 100, 200] }, i: 1,
  }));
  const cars = calls.map(({ line }, i) => ({ line, kind: 'tram', s: 100, next: 1, dwell: [240, 120, 10][i] }));
  const ranges = vi.fn((): number[] => []);
  const traffic = { cars, date: new Date(), lineActive: () => true, closure: { ranges } };
  return { stop: { calls } as unknown as Parameters<typeof stopDepartures>[0], traffic: traffic as unknown as Parameters<typeof stopDepartures>[1], cars, ranges };
}

it('ukáže dvě nejbližší tramvaje podle pohybu, ne podle intervalu', () => {
  const { stop, traffic, cars } = fixture();
  expect(stopDepartures(stop, traffic, 43200)).toBe('17 → Směr 17 · přijíždí\n9 → Směr 9 · asi za 2 min');
  cars[2].next = 2;
  expect(stopDepartures(stop, traffic, 43200)).toContain('22 → Směr 22 · asi za 4 min');
});

it('přepočítá překlad i v téže sekundě a nehlásí vůz za uzavírkou', () => {
  const { stop, traffic, ranges } = fixture(), board = new StopDepartures();
  setLanguage('en');
  expect(board.read(stop, traffic, 43200)).toContain('in about 2 min');
  setLanguage('cs');
  expect(board.read(stop, traffic, 43200)).toContain('přijíždí');
  ranges.mockReturnValue([50, 90]);
  expect(board.read(stop, traffic, 43201)).toBe('');
});

const { routes } = JSON.parse(readFileSync('public/data/transit.json', 'utf8')) as TransitData;
function night(day: number, hour: number) {
  const { stop, traffic } = fixture();
  const route = routes.find(r => r.mode === 'tram' && r.short === '97')!;
  const variant = route.variants.find(v => v.stops[1].name === 'Vypich')!;
  const line = { route, variant } as typeof stop.calls[number]['line'];
  return stopDepartures({ ...stop, calls: [{ line, i: 1 }] }, {
    ...traffic, date: new Date(2026, 0, day), cars: [],
  }, hour * 3600);
}

it('v noci po půlnoci přičte čas do zastávky Vypich', () => {
  expect(night(14, 0)).toContain('97 → Nádraží Hostivař · asi za 12 min');
});

it('v sobotu po půlnoci použije páteční dvacetiminutový takt', () => {
  expect(night(17, 0)).toContain('97 → Nádraží Hostivař · asi za 2 min');
  expect(night(17, 0)).toContain('asi za 22 min');
});

it('po poslední tramvaji nenabídne spoj z příští noci ani odjezd z konečné', () => {
  expect(night(17, 7)).toBe('');
  const { stop, traffic } = fixture();
  stop.calls.forEach(c => c.i = c.line.variant.stops.length - 1);
  expect(stopDepartures(stop, traffic, 43200)).toBe('');
});

it('na Vypichu ve 23.10 nabízí noční tabule jen 97, i když ještě přijíždí denní 22', () => {
  const { stop, traffic, cars } = fixture();
  const lines = ['22', '97'].map(short => {
    const route = routes.find(r => r.mode === 'tram' && r.short === short)!;
    const variant = route.variants.find(v => v.stops[1].name === 'Vypich')!;
    return { route, variant, stopS: [0, 100, 200] } as typeof stop.calls[number]['line'];
  });
  const pole = { ...stop, name: 'Vypich', calls: [{ line: lines[0], i: 1 }] };
  const sys = { ...traffic, date: new Date(2026, 0, 14), lines, cars: [{ ...cars[0], line: lines[0] }] } as unknown as Parameters<StopDepartures['readNight']>[1];
  const board = new StopDepartures(), sec = 23 * 3600 + 600;
  expect(board.read(pole, sys, sec)).toContain('22 →');
  expect(board.readNight(pole, sys, sec)).toBe('97 → Nádraží Hostivař · asi za 32 min');
});
