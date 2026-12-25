import { expect, it } from 'vitest';
import { Economy } from '../../src/activities/Economy';
import { GameTime } from '../../src/core/GameTime';

it('jízdenka odpočítává započaté minuty od nákupu, ne od celé minuty hodin', () => {
  const time = new GameTime(17);
  const economy = new Economy({ notify() {} }, time);
  expect(economy.ticketMinutes).toBe(0);
  economy.buyTicket('30');
  time.seconds = 76.9;
  expect(economy.ticketMinutes).toBe(30);
  time.seconds = 77;
  expect(economy.ticketMinutes).toBe(29);
  time.seconds = 1817;
  expect(economy.ticketMinutes).toBe(0);
  time.seconds += 300;
  expect(economy.ticketMinutes).toBe(0);
});
