import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { pointInRing } from '../../src/core/util';
import { distance, foot, museum, nearest, probe, survey } from '../../tools/ipr-3d/strahov-muzeum.mjs';

const tile = decodeTile(readFileSync(new URL('../../public/data/world/t_-5_0.bin', import.meta.url)));
const s = survey(tile);

it('POI i automatická značka jsou uvnitř části 602060587, nikoliv na vstupu', () => {
  const part = tile.buildings.find(r => r.id === 602060587);
  const monastery = tile.buildings.find(r => r.id === 6268801);
  for (const p of [s.origin, s.marker]) {
    expect(pointInRing(...p, part.p)).toBe(true);
    expect(pointInRing(...p, monastery.p)).toBe(false);
  }
  const edge = monastery.p.slice(120, 124);
  expect(distance(s.south, foot(s.south, edge.slice(0, 2), edge.slice(2)))).toBeCloseTo(.044, 3);
  expect(distance(s.south, s.origin)).toBeCloseTo(2.088, 3);
  expect(distance(s.south, s.marker)).toBeCloseTo(.9, 6);
  expect(distance(s.north, s.marker)).toBeCloseTo(5.192, 3);
  expect(distance(s.marker, [-2171.65, 161.9])).toBeCloseTo(86.53, 2);
});

it('starší práh není společný vstup na konci pěšiny 388837575', () => {
  expect(distance(s.north, s.east)).toBeLessThan(.21);
  expect(distance(s.east, s.west)).toBeGreaterThan(80);
  expect(distance(s.approach, s.west)).toBeCloseTo(.948, 3);
  expect(s.street.at(-1)).toEqual(s.common[0]);
  expect(s.street.at(-1)).toEqual(s.court[0]);
  expect(s.common.at(-1)).toEqual(s.approach);
});

it('odmítne záměnu POI, posun konce cesty i kolmici mimo stěnu', () => {
  expect(() => survey({ ...tile, pois: tile.pois.filter(p => p.id !== museum) })).toThrow(/POI/);
  const roads = tile.roads.map(r => r.id === 388837575 ? { ...r, p: [0, ...r.p.slice(1)] } : r);
  expect(() => survey({ ...tile, roads })).toThrow(/Vstupy/);
  expect(() => foot([2, 1], [0, 0], [1, 0])).toThrow(/Pata/);
});

it('sonda rozliší volný bod na krajní kružnici a bližší nabídku', () => {
  const collision = {
    groundAt: () => ({ y: 1 }), inside: () => false, resolve: () => ({ hit: false }),
    freeSpot: (x, z, r, max) => x === 2.19 && z === 0 && r === .35 && max === 0,
  };
  expect(probe([0, 0], collision)).toMatchObject({ free: 1, usable: 1 });
  expect(probe([0, 0], collision, [{ x: 2, z: 0 }])).toMatchObject({ free: 1, usable: 0 });
});

it('nejbližší vzorek vybírá podle vzdálenosti, nikoliv pořadí průchodu', () => {
  const p = nearest([0, 0], { freeSpot: (x, z) => x === -1 || (x === .03 && z === -.04) });
  expect(p).toEqual({ x: .03, z: -.04, distance: .05 });
});
