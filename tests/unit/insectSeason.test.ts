import { expect, it } from 'vitest';
import { faunaCalendar } from '../../src/city/faunaCalendar';
const june = { month: 5, day: 15, hour: 21, elevation: -2, temp: 21, rain: 0, snow: 0, wind: 2 };
it('omezí rojení na teplý suchý letní večer a odliší noc od dne', () => {
  const at = (c: Partial<typeof june>) => faunaCalendar({ ...june, ...c });
  expect(at({}).midge).toBeGreaterThan(0);
  expect(at({ hour: 4 }).midge).toBe(0);
  expect(at({ month: 8 }).midge).toBe(0);
  expect(at({ elevation: -12 }).moth).toBeGreaterThan(0);
  expect(at({ elevation: 22 }).moth).toBe(0);
  for (const adverse of [
    { month: 0 },
    { month: 2 },
    { month: 9 },
    { temp: 8 },
    { wind: 8 },
    { rain: 0.01 },
    { snow: 0.01 },
  ])
    for (const elevation of [-12, -2, 22]) {
      const { bee, butterfly, moth, midge } = at({ ...adverse, elevation });
      expect(bee + butterfly + moth + midge).toBe(0);
    }
  for (const month of [3, 8]) expect(at({ month, elevation: 22 }).bee).toBeGreaterThan(0);
  expect(at({ elevation: -12 }).squirrel).toBe(0);
  expect(at({ elevation: -12 }).cat).toBeGreaterThan(at({ elevation: 22 }).cat);
  expect(at({ month: 0 }).nutria).toBeGreaterThan(0);
});

it('limits wasps to late summer and fireflies to the brief June dusk window', () => {
  const at = (c: Partial<typeof june>) => faunaCalendar({ ...june, ...c });
  const waspPeak = at({ month: 7, day: 27, hour: 15, elevation: 35, temp: 25 });
  expect(waspPeak.wasp).toBeGreaterThan(0);
  expect(at({ month: 5, day: 27, hour: 15, elevation: 35 }).wasp).toBe(0);
  expect(at({ month: 7, day: 27, hour: 2, elevation: -15 }).wasp).toBe(0);
  expect(at({ month: 7, day: 27, temp: 10 }).wasp).toBe(0);

  const glow = at({ month: 5, day: 25, hour: 22, elevation: -5 });
  expect(glow.firefly).toBeGreaterThan(0);
  expect(at({ month: 5, day: 25, hour: 12, elevation: 20 }).firefly).toBe(0);
  expect(at({ month: 7, day: 2, hour: 22, elevation: -5 }).firefly).toBe(0);
  for (const adverse of [{ rain: 0.01 }, { snow: 0.01 }, { wind: 8 }, { temp: 8 }]) {
    expect(at({ month: 5, day: 25, elevation: -5, ...adverse }).firefly).toBe(0);
    expect(at({ month: 7, day: 27, elevation: 35, ...adverse }).wasp).toBe(0);
  }
});
