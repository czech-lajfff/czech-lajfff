import { describe, expect, it } from 'vitest';
import type { PitchRec } from '../../src/data/types';
import {
  BASKETBALL_BALL_RADIUS, BASKETBALL_NET_LENGTH, BASKETBALL_RIM_INNER_RADIUS, ballisticVelocity, basketCrossing,
  courtContains, dribbleMotion, fromCourt, netVelocity, playerShotVelocity, rimLocalZ, shootingSpot, shotElevation, shotPoints, toCourt,
} from '../../src/sports/basketballRules';

const pitch: PitchRec = { sport: 'basketball', x: 120, z: -45, h: 0.63, length: 28, width: 15 };

describe('basketbal na hřišti', () => {
  it('převádí otočený kurt a hlídá obvod v lokální rovině', () => {
    const world = fromCourt(pitch, 6, -9);
    expect(toCourt(pitch, world.x, world.z).localX).toBeCloseTo(6);
    expect(toCourt(pitch, world.x, world.z).localZ).toBeCloseTo(-9);
    expect(courtContains(pitch, world.x, world.z)).toBe(true);
    const outside = fromCourt(pitch, pitch.width / 2 + 0.1, 0);
    expect(courtContains(pitch, outside.x, outside.z)).toBe(false);
    expect(courtContains(pitch, outside.x, outside.z, 0.2)).toBe(true);
  });

  it('síťka stáhne míč ke středu obroučky a přibrzdí ho, dolů ale padá pořád', () => {
    const rim = { x: 2, y: 3.05, z: 5 };
    for (const vy of [-0.2, -4, -8]) {
      const at = { x: 2.08, y: 3.05, z: 4.94 }, v = netVelocity(at, { x: 1.5, y: vy, z: -2 }, rim), time = BASKETBALL_NET_LENGTH / -v.y;
      expect(v.y).toBeLessThanOrEqual(-1); expect(v.y).toBeGreaterThanOrEqual(-3);
      expect(at.x + v.x * time).toBeCloseTo(rim.x); expect(at.z + v.z * time).toBeCloseTo(rim.z);
    }
  });

  it('přiděluje jeden či dva body podle skutečné obloukové čáry', () => {
    const near = fromCourt(pitch, 0, rimLocalZ(pitch, -1) + 2);
    const far = fromCourt(pitch, 0, 0);
    const corner = fromCourt(pitch, 7, -5);
    expect(shotPoints(pitch, near.x, near.z, -1)).toBe(1);
    expect(shotPoints(pitch, far.x, far.z, -1)).toBe(2);
    expect(shotPoints(pitch, corner.x, corner.z, -1)).toBe(2);
  });

  it('rohová střela u základní čáry je za trojkovou linií', () => {
    const south = fromCourt(pitch, 7, -13);
    const north = fromCourt(pitch, -7, 13);
    const inside = fromCourt(pitch, 6.5, -13);
    expect(shotPoints(pitch, south.x, south.z, -1)).toBe(2);
    expect(shotPoints(pitch, north.x, north.z, 1)).toBe(2);
    expect(shotPoints(pitch, inside.x, inside.z, -1)).toBe(1);
  });

  it('koš uzná jen sestupný průlet středem volného otvoru', () => {
    const rim = { x: 5, y: 3.05, z: -2 };
    expect(basketCrossing({ x: 5, y: 3.4, z: -2 }, { x: 5, y: 2.8, z: -2 }, rim)).toBeCloseTo(0.5833333);
    expect(basketCrossing({ x: 5, y: 2.8, z: -2 }, { x: 5, y: 3.4, z: -2 }, rim)).toBeNull();
    expect(basketCrossing({ x: 5 + BASKETBALL_RIM_INNER_RADIUS, y: 3.4, z: -2 },
      { x: 5 + BASKETBALL_RIM_INNER_RADIUS, y: 2.8, z: -2 }, rim)).toBeNull();
    expect(basketCrossing({ x: 5, y: 3.4, z: -2 }, { x: 5, y: 2.8, z: -2 }, rim, 0.24)).toBeNull();
  });

  it('nabíjení upravuje rychlost a sklon kamery oblouk, nikoli směr stran', () => {
    const low = playerShotVelocity(Math.PI / 2, 0.08, 0);
    const full = playerShotVelocity(Math.PI / 2, 0.08, 1);
    expect(low.x).toBeGreaterThan(0);
    expect(Math.abs(low.z)).toBeLessThan(1e-8);
    expect(Math.hypot(full.x, full.y, full.z)).toBeGreaterThan(Math.hypot(low.x, low.y, low.z));
    expect(full.y).toBeGreaterThan(0);
    expect(playerShotVelocity(0, 1.35, 0).y).toBeGreaterThan(0);
  });

  it('driblink se dotýká podlahy, vrací se do ruky a má nulovou rychlost v krajních fázích', () => {
    const low = dribbleMotion(0, 1.5), high = dribbleMotion(0.5, 1.5), rising = dribbleMotion(0.25, 1.5);
    expect(low.height).toBeCloseTo(BASKETBALL_BALL_RADIUS + 0.025);
    expect(high.height).toBeGreaterThan(low.height + 0.5);
    expect(low.vy).toBeCloseTo(0);
    expect(high.vy).toBeCloseTo(0);
    expect(rising.vy).toBeGreaterThan(0);
  });

  it('AI dokáže vyřešit balistický hod a nepřijme nemožný cíl', () => {
    const from = { x: 0, y: 2.05, z: 0 }, to = { x: 5.5, y: 3.05, z: 0 };
    const velocity = ballisticVelocity(from, to, 0.82)!;
    const horizontal = Math.hypot(velocity.x, velocity.z);
    const time = 5.5 / horizontal;
    expect(from.y + velocity.y * time - 0.5 * 9.81 * time * time).toBeCloseTo(to.y, 5);
    expect(ballisticVelocity(from, { x: 0.2, y: 20, z: 0 }, 0.82)).toBeNull();
  });

  it('střela soupeře padá do obroučky aspoň pod 45° zblízka i z dálky', () => {
    const rim = { x: 0, y: 3.05, z: 0 };
    for (const range of [1, 2.6, 5.2]) {
      const from = { x: range, y: 2, z: 0 }, v = ballisticVelocity(from, rim, shotElevation(from, rim))!;
      const time = range / Math.hypot(v.x, v.z);
      expect((9.81 * time - v.y) / Math.hypot(v.x, v.z)).toBeGreaterThanOrEqual(0.999);
    }
  });

  it('soupeř zpod koše nejdřív vykročí do pole, z dálky dojde na dostřel a jinde zůstane', () => {
    const rim = { x: 0, z: 12.4 }, centre = { x: 0, z: 0 };
    for (const at of [{ x: 0.5, z: 12.8 }, { x: 0, z: 12.4 }, { x: 0, z: 13.4 }]) {
      const spot = shootingSpot(at, rim, centre, 1.3, 5.2);
      expect(spot.x).toBeCloseTo(0); expect(spot.z).toBeCloseTo(11.1);
    }
    expect(shootingSpot({ x: 0, z: 2.4 }, rim, centre, 1.3, 5.2).z).toBeCloseTo(7.2);
    expect(shootingSpot({ x: 2, z: 9 }, rim, centre, 1.3, 5.2)).toEqual({ x: 2, z: 9 });
  });
});
