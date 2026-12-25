import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { klarovDoor } from '../../src/activities/klarovDoors';
import { pointInRing } from '../../src/core/util';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { toLocal } from '../../src/geo/proj';

const { buildings, pois, roads } = decodeTile(readFileSync('public/data/world/t_-2_-1.bin'));
const sidewalk = roads.find(r => r.id === 1198514939)!;

it.each([
  { id: 316726314, house: 511467472, part: 481427435, lat: 50.0910817, lon: 14.4107383 },
  { id: 534882294, house: 511467473, part: 481427436, lat: 50.0911648, lon: 14.4106420 },
])('POI $id: přístup z chodníku u hlavního vstupu', ({ id, house, part, lat, lon }) => {
  const hotel = pois.filter(p => p.id === id);
  expect(hotel).toHaveLength(1);
  expect(hotel[0].k).toBe('hotel');
  expect(pointInRing(hotel[0].x, hotel[0].z, buildings.find(b => b.id === house)!.p)).toBe(true);
  const [ex, ez] = toLocal(lat, lon);
  const { x, z } = klarovDoor(id, buildings)!;
  expect(Math.hypot(x - ex, z - ez)).toBeLessThan(2.2);
  // Normála uličního líce vystupujícího přízemí. Před prahem musí jít stisknout E.
  const p = buildings.find(b => b.id === part)!.p;
  const i = p.findIndex((v, i) => i % 2 === 0 && Math.hypot(v - ex, p[i + 1] - ez) < .08);
  expect(i).toBeGreaterThan(1);
  const dx = p[i + 2] - p[i - 2], dz = p[i + 3] - p[i - 1], len = Math.hypot(dx, dz);
  expect(Math.hypot(x - (ex - .9 * dz / len), z - (ez + .9 * dx / len))).toBeLessThan(2.2);
  expect(buildings.some(b => pointInRing(x, z, b.p))).toBe(false);
  const [ax, az, bx, bz] = sidewalk.p.slice(-4);
  const dist = Math.abs((x - ax) * (bz - az) - (z - az) * (bx - ax)) / Math.hypot(bx - ax, bz - az);
  expect(dist).toBeLessThan(sidewalk.w / 2);
  expect(klarovDoor(id, buildings.filter(b => b.id !== part))).toBeUndefined();
  expect(klarovDoor(id, buildings.map(b => b.id === part ? { ...b, p: p.slice(i + 2) } : b))).toBeUndefined();
});

it('nemění sousední restauraci ani jiná ubytování', () => {
  expect(klarovDoor(310452644, buildings)).toBeUndefined();
  expect(klarovDoor(270463983, buildings)).toBeUndefined();
});
