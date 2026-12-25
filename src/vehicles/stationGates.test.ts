import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeTile, tileFile } from '../data/worldCodec.mjs';
import type { ServicesData } from '../data/services';
import { atStationGate, STATION_GATES, withoutStationGates } from './stationGates';

it('výjezdy odpovídají stanicím v datech', () => {
  const { sites } = JSON.parse(readFileSync('public/data/services.json', 'utf8')) as ServicesData;
  const gates = sites.filter(s => s.kind !== 'hospital').map(s => [...s.door, s.drive.x, s.drive.z]).filter(([a, b, c, d]) => Math.hypot(a - c, b - d) <= 20);
  expect(STATION_GATES).toHaveLength(gates.length);
  gates.forEach((g, i) => g.forEach((v, k) => expect(STATION_GATES[i][k]).toBeCloseTo(v, 0)));
});

it('před vraty hasičských stanic 2 a 4 se neparkuje, naproti a dál v ulici ano', () => {
  const closed = STATION_GATES.map(([x, z]) => {
    let n = 0;
    for (const i of [-1, 0, 1]) for (const k of [-1, 0, 1]) {
      const cars = decodeTile(readFileSync(`public/data/world/${tileFile(Math.floor(x / 500) + i, Math.floor(z / 500) + k)}`)).cars ?? new Float32Array(), left = withoutStationGates(cars);
      expect(withoutStationGates(left)).toBe(left);
      n += (cars.length - left.length) / 3;
    }
    return n;
  });
  expect(closed.filter(Boolean).sort()).toEqual([2, 3]);
  // protější strana ulice u stanice 2
  const [doorX, doorZ, x, z] = STATION_GATES.find(g => g[0] === 1970.1)!;
  expect(atStationGate(x + (doorX - x) * 0.7, z + (doorZ - z) * 0.7)).toBe(true);
  expect(atStationGate(x - (doorX - x) * 0.7, z - (doorZ - z) * 0.7)).toBe(false);
});
