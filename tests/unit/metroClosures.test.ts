import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import type { TransitData } from '../../src/data/types';
import { Navigation } from '../../src/roads/Navigation';
import { metroClosures, stationsOnLine } from '../../src/transit/metroClosures';
import { metroPlanner } from '../../src/transit/metroRoutes';

const data = JSON.parse(readFileSync('public/data/transit.json', 'utf8')) as TransitData;
const st = (name: string) => data.metroStations.find(s => s.name === name)!;
const morning = 4.5 * 3600;

it.each([
  ['Flora', new Date(2026, 1, 2), new Date(2027, 2, 1)],
  ['Hradčanská', new Date(2027, 0, 16), new Date(2028, 0, 1)],
] as const)('výluka %s respektuje hranice provozního dne', (name, first, after) => {
  expect(metroClosures(first, morning - 1).has(name)).toBe(false);
  expect(metroClosures(first, morning).has(name)).toBe(true);
  expect(metroClosures(after, morning - 1).has(name)).toBe(true);
  expect(metroClosures(after, morning).has(name)).toBe(false);
});

it('Flora se během výluky doplní mezi sousední stanice právě jednou a jen na A', () => {
  const closed = metroClosures(new Date(2027, 0, 20), 43200);
  const names = stationsOnLine(data.metroStations, 'A', closed).map(s => s.name);
  expect(names.slice(names.indexOf('Želivského'), names.indexOf('Želivského') + 3)).toEqual(['Želivského', 'Flora', 'Jiřího z Poděbrad']);
  expect(names.filter(n => n === 'Hradčanská')).toHaveLength(1);
  expect(stationsOnLine(data.metroStations, 'B', closed).some(s => s.name === 'Flora')).toBe(false);
});

it('Hradčanskou lze projet beze změny doby, nelze tam vystoupit ani nastoupit', () => {
  const a = st('Dejvická'), b = st('Malostranská'), h = st('Hradčanská');
  const before = metroPlanner(data, 43200, new Date(2027, 0, 15));
  const during = metroPlanner(data, 43200, new Date(2027, 0, 16));
  expect(before(a, b)?.stops).toContain(h.name);
  expect(during(a, h)).toBeNull();
  expect(during(h, a)).toBeNull();
  expect(during(a, b)?.stops).toEqual([b.name]);
  expect(during(a, b)?.passedStops).toBe(1);
  expect(during(a, b)?.ride).toBe(before(a, b)?.ride);
  expect(during(b, a)?.stops).toEqual([a.name]);
  expect(during(st('Národní třída'), a)?.stops).not.toContain(h.name);
});

it('navigace v noci ani při výluce neposílá k zavřenému vstupu', () => {
  const h = st('Hradčanská');
  const { x, z } = h.entrances[0] ?? h;
  const time = { date: new Date(2027, 0, 15), seconds: 43200 };
  const stop = { x: x + 100, z, name: 'Tramvaj', lines: new Set(['22']), calls: [] };
  const nav: Navigation = Object.assign(Object.create(Navigation.prototype), {
    ctx: { transit: data, time }, transit: { stops: [stop], closure: { active: false, ranges: () => [] } },
  });
  const advice = () => nav.transitAdvice(x, z, x + 1500, z);
  expect(advice()?.x).toBe(x);
  time.seconds = 3600;
  expect(advice()?.x).toBe(stop.x);
  time.date = new Date(2027, 0, 16);
  time.seconds = 43200;
  expect(advice()?.x).toBe(stop.x);
});
