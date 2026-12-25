import { expect, it } from 'vitest';
import { Navigation } from '../../src/roads/Navigation';
import { openLines, stopShut } from '../../src/transit/openService';

const line = (short: string) => ({ route: { short }, track: { short } as never, stopS: [0, 500, 1000] });
const l9 = line('9'), l22 = line('22');
/** linka 9 je zavřená od 700. metru, linka 22 jede celá */
const closure = { active: true, ranges: (track: unknown) => (track === l9.track ? [700, 800] : []) };
const at = (name: string, x: number, ...calls: { line: ReturnType<typeof line>; i: number }[]) =>
  ({ name, x, z: 0, lines: new Set(calls.map(c => c.line.route.short)), calls });

it('zastávka před uzavírkou slouží, za jejím začátkem ne', () => {
  expect([0, 1, 2].map(i => stopShut({ line: l9, i }, closure))).toEqual([false, false, true]);
  const both = at('Obě', 0, { line: l9, i: 2 }, { line: l22, i: 1 });
  expect([...openLines(both, closure)]).toEqual(['22']);
  expect([...openLines(both, { active: false, ranges: () => [] })]).toEqual(['9', '22']);
});

it('plánovač cesty při závodu neposílá na zastávku ani na linku, kterou uzavírka zkrátila', () => {
  const shut = at('Zavřená', 0, { line: l9, i: 2 }), start = at('Start', 100, { line: l9, i: 2 }, { line: l22, i: 0 });
  const end = at('Cíl', 3000, { line: l9, i: 2 }, { line: l22, i: 2 });
  const transit = { stops: [shut, start, end], closure: { active: false, ranges: (_track: unknown) => [] as number[] } };
  const nav: Navigation = Object.assign(Object.create(Navigation.prototype), {
    ctx: { transit: { metroStations: [], routes: [] }, time: { date: new Date(2027, 4, 2), seconds: 43200 } }, transit,
  });
  const advice = () => nav.transitAdvice(0, 0, 3000, 0)!;
  expect(advice().x).toBe(0);
  transit.closure = closure;
  expect(advice().x).toBe(100);
  expect(advice().text).toContain('22');
  expect(advice().text).not.toMatch(/\b9\b/);
});
