import { expect, it } from 'vitest';
import { Economy } from '../../src/activities/Economy';
import { GameTime } from '../../src/core/GameTime';

it.each([
  { hranice: 'půlnoc na přestupný den', start: '2024-02-28T22:45:00Z', den: 29, hodiny: '00:15' },
  { hranice: 'jarní přeskočení hodiny', start: '2024-03-31T00:45:00Z', den: 31, hodiny: '03:15' },
  { hranice: 'podzimní opakování hodiny', start: '2024-10-27T00:45:00Z', den: 27, hodiny: '02:15' },
])('jízdenka platí přesně 30 skutečných minut: $hranice', ({ start, den, hodiny }) => {
  let now = Date.parse(start);
  const time = new GameTime(undefined, () => now);
  const economy = new Economy({ notify() {} }, time);
  expect(economy.buyTicket('30')).toBe(true);

  now += 1_799_000;
  time.update(0);
  expect(economy.hasValidTicket()).toBe(true);
  expect(economy.ticketMinutes).toBe(1);

  now += 1000;
  time.update(0);
  expect(time.today.d).toBe(den);
  expect(time.format()).toBe(hodiny);
  expect(economy.hasValidTicket()).toBe(false);
  expect(economy.ticketMinutes).toBe(0);
});
