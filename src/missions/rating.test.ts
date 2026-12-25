import { expect, it } from 'vitest';
import { addImpact, cleanDrive, crossedStop, overloaded, settleRating, scoreStars } from './rating';
import type { SignalStop } from '../roads/signals';

it('průjezd jen přes červenou stopčáru ve směru pruhu, ne podruhé z čáry', () => {
  const stop = { x: 0, z: 0, h: 0, u0: 0, u1: 3 } as SignalStop;
  const cross = (x: number, a: number, b: number) => crossedStop({ x, z: a }, { x, z: b }, stop);
  expect(cross(1, -2, 0)).toBe(true);
  for (const [x, a, b] of [[1, 0, 2], [1, 2, -2], [4, -2, 2]]) expect(cross(x, a, b)).toBe(false);
});

it('přetížení zahrnuje oblouk i brzdu a mezi prahy setrvá', () => {
  expect(overloaded(false, 0.1, 0, 0.1, 10)).toBe(true);
  expect(overloaded(false, 0.1, -1, 0, 10)).toBe(true);
  expect(overloaded(false, 0.1, -0.6, 0, 10)).toBe(false);
  expect(overloaded(true, 0.1, -0.6, 0, 10)).toBe(true);
});

it('srážka a červená ovlivní i vlastní tarif, škoda se strhne nejvýše do výplaty', () => {
  const tariff = { stars: 5, pay: 100, tip: 20 }, loss = cleanDrive();
  expect(settleRating(tariff, loss)).toEqual(tariff);
  loss.redLights++;
  expect(settleRating(tariff, loss)).toEqual({ stars: 4, pay: 100, tip: 10 });
  addImpact(loss, 20, 0.5);
  expect(settleRating(tariff, loss)).toEqual({ stars: 2, pay: 70, tip: 0 });
  addImpact(loss, 50, 1);
  expect(settleRating(tariff, loss)).toEqual({ stars: 1, pay: 0, tip: 0 });
});
it('chráněná mzda se škodou nekrátí, škoda sníží jen hodnocení a odměnu nad mzdu', () => {
  const wage = { stars: 5, pay: 117, tip: 0, protectedPay: 117 };
  expect(settleRating(wage, { ...cleanDrive(), impacts: 1, vehicleDamage: 117 })).toEqual({ stars: 3, pay: 117, tip: 0 });
  const bonus = { stars: 5, pay: 150, tip: 0, protectedPay: 117 };
  expect(settleRating(bonus, { ...cleanDrive(), impacts: 1, vehicleDamage: 40 })).toEqual({ stars: 3, pay: 117, tip: 0 });
  expect(settleRating(bonus, { ...cleanDrive(), vehicleDamage: 20 })).toEqual({ stars: 4, pay: 130, tip: 0 });
});

it('body z jízdního řádu převádí na hvězdy, s vynechanou zastávkou nejvýš čtyři', () => {
  expect([scoreStars(100), scoreStars(74), scoreStars(100, 1), scoreStars(0, 3)]).toEqual([5, 4, 4, 1]);
});
