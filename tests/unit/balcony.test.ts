import { expect, it } from 'vitest';
import { mappedBalconies, panelBalconies } from '../../src/world/balcony';
import { NearFacadeIndex } from '../../src/world/nearFacadeIndex';
import type { BuildingRec } from '../../src/data/types';

const rec: BuildingRec = { id: 5, p: Float32Array.of(0,0,42,0,42,12,0,12), h: 14.2 };
it('samostatná část z OSM má jedinou desku pod horním okrajem zábradlí', () => {
  expect(mappedBalconies({ ...rec, minH: 9.9 }, 2).map(d => d.y)).toEqual([15.2]);
  expect(mappedBalconies(rec, 0)).toHaveLength(4);
});
it('panel má balkony v rastru lodžií jen na volných dlouhých stěnách', () => {
  const decks = panelBalconies(rec, 5, (_,z) => z < 0);
  expect(decks.length).toBeGreaterThan(0);
  for (const b of decks) { expect(b.y).toBeGreaterThan(8); expect(b.y).toBeLessThan(19); expect(Math.max(...Array.from(b.p).filter((_,i) => i%2))).toBe(0); }
  expect(panelBalconies(rec, 0, () => false)).toEqual([]);
});
it('přepisuje jen blízkou příponu, zachová původní indexy pro návrat kamery', () => {
  const a = Uint16Array.of(99,1,2,3,4,5,6);
  const ranges = [0,1].map(i => ({ x: i*100, y: 0, z: 0, start: 1+i*3, count: 3 }));
  const c = new NearFacadeIndex(ranges,a);
  const move = (x: number) => c.select({ x, y:0, z:0 },60,a);
  expect(move(100)).toBe(true); expect([...a.slice(0,4)]).toEqual([99,4,5,6]);
  expect(move(101)).toBe(false); move(50); expect([...a]).toEqual([99,1,2,3,4,5,6]);
  move(160); expect(c.count).toBe(0);
});

it('zakreslený balkon není plný hranol domu: celý jeho index patří do blízkého rozsahu', async () => {
  const { buildTileQuadrants, markFreeEdges } = await import('../../src/world/buildingGeometry');
  const buildings = [{ rec: { ...rec, t: 'balcony', minH: 9.9 }, base: 0, top: rec.h }];
  markFreeEdges(buildings);
  const g = buildTileQuadrants(buildings, () => false, 100, 100)[0]!;
  expect(g.detail?.start).toBe(0);
  expect(g.near).toHaveLength(1);
  expect(g.near![0].count).toBe(g.index.length);
});
