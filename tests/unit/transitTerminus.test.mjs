import { afterEach, expect, it, vi } from 'vitest';
import { waitForTerminus } from '../lib/transit-terminus.mjs';

afterEach(() => vi.unstubAllGlobals());

function ride(outcome) {
  const car = { line: { track: { length: 600 } }, s: 572, next: 4, stoppedAt: -1, dwell: 0 };
  const game = { simTime: 0, transitSys: { riding: car } };
  vi.stubGlobal('window', { game });
  return {
    game,
    evaluate: async (fn, arg) => fn(arg),
    waitForTimeout: async () => {
      const t = ++game.simTime;
      if (t === 2) Object.assign(car, { s: 580, next: 5, stoppedAt: 4, dwell: 14 });
      if (t > 2 && t <= 16) car.dwell--;
      if (t > 16 && t <= 21) car.s += 4;
      if (t === 21 && outcome === 'exit') game.transitSys.riding = null;
      if (t === 21 && outcome === 'restart') Object.assign(car, { s: 0, next: 0 });
    },
  };
}

it('počká na stání 14 s a dojezd od poslední zastávky na konec trati', async () => {
  const page = ride('exit');
  expect(await waitForTerminus(page, 4)).toEqual({ arrival: { dwell: 14, remaining: 20 }, result: 'vystoupil' });
  expect(page.game.simTime).toBe(21);
});

it('rozliší návrat s cestujícím na začátek a nedokončenou jízdu', async () => {
  expect((await waitForTerminus(ride('restart'), 4)).result).toBe('novy-spoj');
  expect((await waitForTerminus(ride('stuck'), 4)).result).toBe(false);
});
