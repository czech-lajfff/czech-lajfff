import { readFileSync } from 'node:fs';
import { decodeTile, TILE_SIZE } from '../../src/data/worldCodec.mjs';
import { Vector3 } from 'three';
import { expect, it } from 'vitest';
import { photoAxisHeight, photoScore } from '../../src/activities/photoAim';
import { LANDMARKS, isGameplayTarget } from '../../src/data/landmarks';
import { toLocal } from '../../src/geo/proj';

const petrin = LANDMARKS.find(l => l.id === 'petrin')!;
const aim = (distance: number, height: number) => new Vector3(distance, height - 1.7, 0).normalize();
const tower = (distance: number, direction: Vector3) =>
  photoScore(direction, distance, -1.7, 0, 420, petrin.photoHeight, () => petrin.photoHeight);

it.each([0, 12, 29, 58])('Petřín zblízka, záměr ve výšce %i m', height => {
  const [x, z] = toLocal(petrin.lat, petrin.lon);
  const distance = Math.hypot(x + 1844, z - 470);
  expect(tower(distance, aim(distance, height))).toBeCloseTo(Math.hypot(distance, 58 - 1.7) / 420);
});

it('z dálky zachová dosah i úhlovou toleranci a odmítne odvrácený pohled', () => {
  expect(tower(400, aim(400, 58))).toBeLessThan(1);
  expect(tower(418, aim(418, 0))).toBe(Infinity);
  expect(tower(400, new Vector3(1, 0, .16).normalize())).toBe(Infinity);
  expect(tower(40, aim(40, 29).negate())).toBe(Infinity);
  expect(tower(40, aim(40, 200))).toBe(Infinity);
});

it('ze dvou památek v záběru má přesně zaměřená přednost před bližší na kraji', () => {
  const fwd = aim(40, 12);
  const other = photoScore(fwd, 30, -1.7, 8, 420, undefined, () => undefined);
  expect(other).toBeLessThan(Infinity);
  expect(tower(40, fwd)).toBeLessThan(other);
});

it('běžný cíl zůstává jediným bodem ve 12 m, pietní místo nelze získat', () => {
  expect(photoAxisHeight({ kind: 'park' }, 0, 0, () => [])).toBeUndefined();
  expect(photoScore(aim(20, 0), 20, -1.7, 0, 420, undefined, () => undefined)).toBe(Infinity);
  expect(isGameplayTarget(LANDMARKS.find(l => l.id === 'stary-zidovsky-hrbitov')!)).toBe(false);
});

const tall = LANDMARKS.filter(l => l.photoHeight !== undefined || l.viewHeight !== undefined || l.kind === 'church');
it.each(tall)('zamíření na svislou osu na datech dlaždic: $id', lm => {
  if (!isGameplayTarget(lm)) {
    expect(lm.id).toBe('stary-zidovsky-hrbitov');
    return;
  }
  const [x, z] = toLocal(lm.lat, lm.lon);
  const height = photoAxisHeight(lm, x, z, () => {
    const buildings = [];
    for (let i = Math.floor((x - 300) / TILE_SIZE); i <= Math.floor((x + 300) / TILE_SIZE); i++)
      for (let j = Math.floor((z - 300) / TILE_SIZE); j <= Math.floor((z + 300) / TILE_SIZE); j++)
        buildings.push(...decodeTile(readFileSync(`public/data/world/t_${i}_${j}.bin`)).buildings);
    return buildings;
  })!;
  expect(height).toBeGreaterThanOrEqual(lm.photoHeight ?? lm.viewHeight ?? 12);
  for (const d of [20, 40, 60]) {
    for (const h of [0, height / 2, height]) {
      const direction = aim(d, h);
      expect(photoScore(direction, d, -1.7, 0, 420, lm.photoHeight, () => height)).toBeLessThan(Infinity);
    }
  }
});
