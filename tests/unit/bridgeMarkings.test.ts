import { expect, it } from 'vitest';
import { bridgeLanes, bridgeMarkings, nearbyTracks, tramBands } from '../../src/world/bridgeMarkings';
import { readRoads } from '../../tools/lib/road-files.mjs';

function lines(hw: number, lanes: number, start = 0, length = 12, bands: [number, number][] = []) {
  const result: number[][] = [];
  bridgeMarkings(hw, lanes, start, length, bands, (...p) => result.push(p));
  return result;
}

it('šířka pod 6 m bez čar, na jednom pruhu jen okraje', () => {
  expect(lines(2.99, 2)).toEqual([]);
  expect(lines(3, 1)).toEqual([[-2.65, 0.2, 0, 12], [2.65, 0.2, 0, 12]]);
});

it('zlom nivelety nepřeruší rytmus čar', () => {
  expect(lines(4, 2, 2, 8).slice(2)).toEqual([[0, 0.13, 0, 1], [0, 0.13, 7, 8]]);
  expect(lines(4, 2, 3, 6)).toHaveLength(2);
});

it('tramvajový pás vyloučí čáru jen na své části šířky', () => {
  const s = { ax: 0, az: 0, bx: 100, bz: 0, ha: 1, hb: 2, hw: 6 };
  const bands = tramBands(s, [{ ...s, ax: 20, bx: 40, hw: 1.75 }, { ...s, ax: 110, bx: 120 }]);
  expect(lines(6, 4, 0, 9, bands).map(p => p[0])).toEqual([-5.65, 5.65, -3, 3]);
});

it('počet pruhů souhlasí se silničním grafem včetně Nuselského mostu', () => {
  const { ways } = readRoads('public/data/roads.bin');
  const counts = new Map(Array.from(ways.id, (id, i) => [id, ways.lanes[i]] as const));
  expect(bridgeLanes.get(4083705)).toBe(3);
  for (const [id, lanes] of bridgeLanes) expect(lanes, String(id)).toBe(counts.get(id));
});

it('nesouměrné koleje na Mánesově mostě nevytvoří jedinou krajní čáru', () => {
  expect(lines(3.7, 2, 0, 195, [[-3.206, 0.294], [-0.198, 3.33]])).toEqual([]);
});

it('výběr blízkých kolejí nemění čáry oproti procházení všech', () => {
  let seed = 7;
  const random = (span: number) => (seed = (seed * 48271) % 2147483647) / 2147483647 * span;
  const seg = (length: number, hw: number) => {
    const ax = random(400), az = random(400), a = random(2 * Math.PI), l = random(length);
    return { ax, az, bx: ax + Math.cos(a) * l, bz: az + Math.sin(a) * l, ha: 0, hb: 0, hw };
  };
  const tracks = Array.from({ length: 300 }, () => seg(60, 0.5 + random(2)));
  const near = nearbyTracks(tracks);
  for (let i = 0; i < 400; i++) {
    const s = seg(80, 3 + random(8));
    expect(lines(s.hw, 4, 0, 30, tramBands(s, near(s)))).toEqual(lines(s.hw, 4, 0, 30, tramBands(s, tracks)));
  }
});
