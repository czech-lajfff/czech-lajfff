import { it, expect } from 'vitest';
import { catLanding, catWindow } from '../../src/city/catWindow';
import { faunaCalendar } from '../../src/city/faunaCalendar';
import { pointInRing } from '../../src/core/util';

const ring = new Float32Array([0, 0, 9, 0, 9, 6, 0, 6]);
const house = { id: 8, t: 'apartments', h: 12, p: new Float32Array([-2, -2, 11, -2, 11, 8, -2, 8]), holes: [ring] };

it('vybere okno první ze tří os, nikoli prostřední dveře', () => {
  const w = catWindow(house)!;
  expect(w.x).toBeCloseTo(1.5);
  expect(w.z).toBeCloseTo(0.14);
  expect(pointInRing(w.x + 2 * w.nx, w.z + 2 * w.nz, ring)).toBe(true);
});
it('bez dvora, u neobytné budovy a na půdorysu bez místa k seskoku kočka nevznikne', () => {
  for (const b of [
    { ...house, holes: [] },
    { ...house, t: 'church' },
    { ...house, holes: [new Float32Array([0, 0, 9, 0, 9, 1, 0, 1])] },
  ])
    expect(catWindow(b)).toBeUndefined();
});

it('upřednostní večerní soumrak před hlubokou nocí, ránem i polednem', () => {
  const activity = (hour: number, elevation: number) =>
    faunaCalendar({
      month: 5,
      day: 15,
      hour,
      elevation,
      rain: 0,
      snow: 0,
      wind: 1,
      temp: 20,
    }).cat;
  expect(activity(21, -2)).toBeGreaterThan(0.7);
  expect(activity(21, -2)).toBeGreaterThan(activity(4, -2));
  expect(activity(1, -18)).toBeLessThan(0.7);
  expect(activity(1, -18)).toBeGreaterThan(activity(12, 55));
});

it('na hráče zleva reaguje šikmým seskokem doprava, ne za zeď', () => {
  const w = catWindow(house)!;
  const target = catLanding(w.x, w.z, w.nx, w.nz, ring, w.x - 1, w.z + 1)!;
  expect(target.x).toBeGreaterThan(w.x);
  expect(target.z).toBeGreaterThan(w.z);
  expect(pointInRing(target.x, target.z, ring)).toBe(true);
});
