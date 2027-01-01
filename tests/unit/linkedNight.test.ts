import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { TransitData } from '../../src/data/types';
import { lineRunning } from '../../src/transit/schedule';
import { LinkedNight, linkedNight } from '../../src/ui/stopDepartures';

const data = JSON.parse(readFileSync('public/data/transit.json', 'utf8')) as TransitData;
const r = data.routes.find((x) => x.short === '20' && x.mode === 'tram')!;
const v = r.variants.find((x) => x.headsign === 'Sídliště Modřany')!;
const i = v.stops.findIndex((s) => s.name === 'Malostranské náměstí');
const line = { route: r, variant: v, stopS: v.stops.map((_, k) => k * 300) };
const stop = { name: v.stops[i].name, calls: [{ line, i }] };
const nightStops = [{ name: stop.name }];
const at = (h: number, m = 0) => h * 3600 + m * 60;

function world(date: Date, cars: unknown[] = [], shut: number[] = []) {
  let passes = 0;
  const closure = { active: shut.length > 0, revision: 0, ranges: () => shut };
  const counted = { [Symbol.iterator]: () => { passes++; return cars[Symbol.iterator](); } };
  return {
    closure, passes: () => passes,
    traffic: (sec: number) => ({ date, cars: counted, closure, lineActive: () => lineRunning(r, v, date, sec, Math.floor(sec / 3600)) }) as never,
  };
}
const day = new Date(2026, 11, 16, 12);

describe('přechod na noční tabuli', () => {
  it.each([[at(22, 59)], [at(23)], [at(4, 59)], [at(5)]])('čas %i: stejný výsledek jako přímý výpočet', (sec) => {
    const w = world(day);
    expect(new LinkedNight().read(stop as never, w.traffic(sec), sec, nightStops)).toBe(linkedNight(stop as never, w.traffic(sec), sec, nightStops));
  });

  it('jen v noci, jen u noční zastávky a ne o Štědrém večeru', () => {
    const read = (date: Date, sec: number, stops = nightStops) => new LinkedNight().read(stop as never, world(date).traffic(sec), sec, stops);
    expect(read(day, at(23))).toBe(stop.name);
    expect(read(day, at(22, 59))).toBeNull();
    expect(read(day, at(23), [{ name: 'Jinde' }])).toBeNull();
    expect(read(new Date(2026, 11, 24, 12), at(23))).toBeNull();
  });

  it('uzavřená zastávka a opožděný poslední vůz', () => {
    const shut = world(day, [], [0, 1e6]);
    expect(new LinkedNight().read(stop as never, shut.traffic(at(23, 30)), at(23, 30), nightStops)).toBeNull();
    const car = { line, kind: 'tram', s: i * 300, next: i + 1, dwell: 13, stoppedAt: i };
    const late = at(23, 51), standing = world(day, [car]);
    expect(new LinkedNight().read(stop as never, standing.traffic(late), late, nightStops)).toBe(stop.name);
  });

  it('za 60 snímků projde vozy nejvýš jednou za sekundu, změnu uzavírky pozná hned', () => {
    const car = { line, kind: 'tram', s: i * 300, next: i + 1, dwell: 13, stoppedAt: i };
    const w = world(day, [car]), board = new LinkedNight();
    for (let f = 0; f < 60; f++) board.read(stop as never, w.traffic(at(23) + f / 60), at(23) + f / 60, nightStops);
    expect(w.passes()).toBe(1);
    w.closure.revision++;
    board.read(stop as never, w.traffic(at(23) + 0.99), at(23) + 0.99, nightStops);
    expect(w.passes()).toBe(2);
    board.read(stop as never, w.traffic(at(23) + 1), at(23) + 1, nightStops);
    expect(w.passes()).toBe(3);
    board.read(stop as never, w.traffic(at(5)), at(5), nightStops);
    expect(w.passes()).toBe(3);
  });
});
