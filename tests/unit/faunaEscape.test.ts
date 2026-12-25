import { describe, expect, it } from 'vitest';
import { nearestFaunaThreat, type FaunaPosition } from '../../src/city/faunaEscape';

const animal: FaunaPosition = { x: 0, y: 1, z: 0 };
const farPlayer: FaunaPosition = { x: 20, y: 1, z: 0 };

describe('úniková reakce městské fauny', () => {
  it('rozpozná hráče i psa v krátkém dosahu a vrátí nejbližšího', () => {
    const player = { x: 3, y: 1, z: 0 }, dog = { x: 1, y: 1.4, z: 0 };
    expect(nearestFaunaThreat(animal, player)).toBe(player);
    expect(nearestFaunaThreat(animal, farPlayer, [dog])).toBe(dog);
    expect(nearestFaunaThreat(animal, player, [dog])).toBe(dog);
  });

  it('dává autu širší bezpečnostní odstup, ale ignoruje vzdálené nebo výškově oddělené hrozby', () => {
    const car = { x: 6, y: 1.5, z: 0 }, highDog = { x: 1, y: 7, z: 0 };
    expect(nearestFaunaThreat(animal, farPlayer, [], [car])).toBe(car);
    expect(nearestFaunaThreat(animal, farPlayer, [highDog])).toBeUndefined();
    expect(nearestFaunaThreat(animal, farPlayer, [], [{ ...car, x: 7.1 }])).toBeUndefined();
  });
});
