import { PromenadeLife } from '../../src/world/promenadeLife';
import type { GameTime } from '../../src/core/GameTime';
import type { Collision } from '../../src/world/Collision';
import { expect, it } from 'vitest';
import { riversideMarket, riversideSummer } from '../../src/world/promenadeCalendar';

it('trh se koná pouze v sobotu 8–14 mezi první a poslední tržní sobotou', () => {
  for (const [m, d, h, open] of [
    [1, 24, 10, false], [1, 31, 8, true], [6, 20, 7.99, false], [6, 20, 13.99, true],
    [6, 20, 14, false], [6, 21, 12, false], [12, 19, 12, true], [12, 26, 12, false],
  ] as const) expect(riversideMarket(new Date(2026, m - 1, d), h)).toBe(open);
});

it('paluby mají letní sezónu nezávislou na sobotním trhu', () => {
  for (let m = 1; m <= 12; m++) expect(riversideSummer(new Date(2026, m - 1, 1))).toBe(m >= 5 && m <= 10);
});

it('stánek i jeho překážka zaniknou ve 14 h, kotviště až po sezóně; po odebrání dlaždice nezůstane sedadlo', () => {
  const walls = new Map<string, unknown[]>(), date = new Date(2026, 6, 18);
  const clock = { date, hours: 10 };
  const collision = {
    crownAt: () => 3, terrain: { waterLevelAt: () => 1 },
    addSegs: (key: string, segs: unknown[]) => walls.set(key, segs), removeTile: (key: string) => walls.delete(key),
  };
  const life = new PromenadeLife(collision as unknown as Collision, clock as GameTime);
  const vertex = (z: number) => ({ x: -510, z, nx: 1, nz: 0, s: z });
  life.load('břeh', [{ a: vertex(1928), b: vertex(1934), width: 13, access: { toe: 1928, head: 1934, steps: 5 } }]);
  const count = (x: number) => { life.update(); life.collect(x, 1932, 0, () => {}); return { ...life.drawn }; };
  expect(count(-510)).toEqual({ boats: 1, stalls: 1 });
  expect(walls.get('promenade-life:břeh')).toHaveLength(8);
  expect(count(0)).toEqual({ boats: 0, stalls: 0 });
  clock.hours = 14;
  expect(count(-510)).toEqual({ boats: 1, stalls: 0 });
  expect(walls.get('promenade-life:břeh')).toHaveLength(4);
  const seats = () => {
    const xs: number[] = [];
    life.forEachSeat(-510, 1932, 60, s => xs.push(s.seat.x));
    return xs;
  };
  expect(seats()).toEqual(expect.arrayContaining([-510.81, -499.04])); // hrana a schod
  clock.date = new Date(2026, 0, 10);
  expect(count(-510)).toEqual({ boats: 0, stalls: 0 });
  expect(seats()).toEqual([]);
  expect(walls.size).toBe(0);
  clock.date = date;
  life.update();
  life.unload('břeh');
  expect(seats()).toEqual([]);
  expect(walls.size).toBe(0);
});
