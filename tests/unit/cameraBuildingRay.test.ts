import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { bboxOf, GridIndex } from '../../src/city/spatial';
import { decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { cameraBuildingRay, type CameraVolume } from '../../src/player/cameraBuildingRay';
import { buildingBottom, containsBody } from '../../src/world/buildingContainment';
import { sampleHeight } from '../../src/world/heightfield';

const at = (x: number, y: number, z = 5) => ({ x, y, z });
const block: CameraVolume = { p: [0, 0, 10, 0, 10, 10, 0, 10], bottom: 2, top: 8 };
function grid(...volumes: CameraVolume[]) {
  const index = new GridIndex<CameraVolume>(16);
  for (const v of volumes) index.add('a', v, ...bboxOf(v.p));
  return index;
}

it('ve volnu neodečítá rezervu ani nezamění délku s průmětem', () => {
  for (const length of [6, 27, 46]) {
    const end = at(-1, 4 + length * Math.sin(.78), length * Math.cos(.78));
    const ray = cameraBuildingRay(at(-1, 4, 0), end, grid(block));
    expect(ray.hit).toBeNull();
    expect(ray.distance).toBeCloseTo(length, 10);
  }
});

it('výšku kontroluje v místě stěny, ne uprostřed ramene', () => {
  const index = grid(block);
  const a = at(-3, 2);
  // Uprostřed už nad střechou, při vstupu do zdi teprve y = 6.
  expect(cameraBuildingRay(a, at(9, 18), index)).toEqual({ hit: 5, distance: 4.6, candidates: 1 });
  // Uprostřed ještě pod střechou, stěnu už přelétne.
  expect(cameraBuildingRay(at(-9, 2), at(3, 12), index).hit).toBeNull();
  expect(cameraBuildingRay(at(-9, 12), at(3, 0), index).hit).toBeCloseTo(Math.hypot(9, 9));
});

it('vstup stropem a zespodu bez zdi, svisle i s malým průmětem', () => {
  for (const dx of [0, 1e-10, -.0001]) {
    const a = at(4, 11), b = at(4 + dx, 1);
    expect(cameraBuildingRay(a, b, grid(block)).hit).toBeCloseTo(.3 * Math.hypot(dx, 10), 10);
    expect(cameraBuildingRay(b, a, grid(block)).hit).toBeCloseTo(.1 * Math.hypot(dx, 10), 10);
    expect(cameraBuildingRay(at(-1, 11), at(-1 + dx, 1), grid(block)).hit).toBeNull();
  }
  expect(cameraBuildingRay(at(-.001, 3), at(.001, 7), grid(block)).hit).toBeCloseTo(Math.hypot(.001, 2));
});

it('vodorovně na horní hraně, pod domem, tečna k rohu, souběh i dotyk koncem', () => {
  const index = grid(block);
  expect(cameraBuildingRay(at(-2, 8), at(2, 8), index).hit).toBe(2);
  expect(cameraBuildingRay(at(-2, 8.001), at(2, 8.001), index).hit).toBeNull();
  expect(cameraBuildingRay(at(-2, 1), at(2, 1), index).hit).toBeNull();
  expect(cameraBuildingRay(at(-2, 3, 2), at(2, 3, -2), index).hit).toBeCloseTo(Math.sqrt(8));
  expect(cameraBuildingRay(at(12, 3, 10), at(-1, 3, 10), index).hit).toBe(2);
  expect(cameraBuildingRay(at(-2, 4), at(0, 4), index).distance).toBeCloseTo(1.6);
  expect(cameraBuildingRay(at(10, 12), at(10, 6), index).hit).toBe(4);
});

it('začátek uvnitř, nulové rameno a blízká stěna: nevynucuje minimum za překážkou', () => {
  for (const x of [4, 10, 0]) {
    expect(cameraBuildingRay(at(x, 6), at(-4, 6), grid(block)).hit).toBe(0);
    expect(cameraBuildingRay(at(x, 6), at(x, 6), grid(block)).distance).toBe(0);
  }
  expect(cameraBuildingRay(at(-1, 5), at(-1, 5), grid(block)).hit).toBeNull();
  expect(cameraBuildingRay(at(-.1, 3), at(3, 3), grid(block)).distance).toBe(0);
  expect(cameraBuildingRay(at(-1, 3), at(3, 3), grid(block)).distance).toBeCloseTo(.6);
});

it('otevřený dvůr i díra jsou volné, vnitřní stěna a druhá část domu zůstávají', () => {
  const court = { ...block, holes: [[2, 2, 2, 8, 8, 8, 8, 2]] };
  expect(cameraBuildingRay(at(4, 10), at(4, 3), grid(court)).hit).toBeNull();
  expect(cameraBuildingRay(at(4, 5), at(11, 5), grid(court)).hit).toBe(4);
  expect(cameraBuildingRay(at(8, 5), at(7, 5), grid(court)).hit).toBe(0);
  expect(cameraBuildingRay(at(4, 5), at(11, 5), grid(court, block)).hit).toBe(0);
  const wing = { ...block, p: [0, 0, 10, 0, 10, 2, 2, 2, 2, 10, 0, 10] };
  expect(cameraBuildingRay(at(5, 5), at(11, 5), grid(wing)).hit).toBeNull();
  expect(cameraBuildingRay(at(5, 5), at(-1, 5), grid(wing)).hit).toBe(3);
});

it('pod šikminou rozhoduje rovina krytiny, nikoli výška hřebene', () => {
  const slope = { ...block, top: { x: 0, y: 3, z: 0, dx: .5, dz: .1 } };
  const index = grid(slope);
  expect(cameraBuildingRay(at(-1, 6), at(4, 6), index).hit).toBeNull();
  expect(cameraBuildingRay(at(-1, 6), at(8, 6), index).hit).toBeCloseTo(6);
  expect(cameraBuildingRay(at(5, 7), at(5, 3), index).hit).toBeCloseTo(1);
});

it('šikmý podhled římsy nezaplní prostor pod ní', () => {
  const rim = { ...block, bottom: { x: 0, y: 4, z: 0, dx: .2, dz: 0 } };
  expect(cameraBuildingRay(at(12, 3), at(-1, 3), grid(rim)).hit).toBeNull();
  expect(cameraBuildingRay(at(12, 5), at(-1, 5), grid(rim)).hit).toBeCloseTo(7);
});

it('jen okolní buňky, jeden díl jednou; výpadek dlaždice a obnova bez starého zásahu', () => {
  const long = { ...block, p: [-100, 0, 100, 0, 100, 10, -100, 10] };
  const index = grid(long);
  index.add('daleko', { ...block, p: [990, 0, 999, 0, 999, 10, 990, 10] }, 990, 0, 999, 10);
  const ray = () => cameraBuildingRay(at(-20, 12), at(20, 4), index);
  expect(ray().candidates).toBe(1);
  expect(ray().hit).toBeCloseTo(Math.hypot(20, 4));
  index.removeChunk('a');
  expect(ray().candidates).toBe(0);
  expect(ray().hit).toBeNull();
  index.add('a', long, ...bboxOf(long.p));
  expect(ray().hit).toBeCloseTo(Math.hypot(20, 4));
});

it('Anežský klášter #662: obrys a pata #638, odlišení chyby délky od chyby kóty', () => {
  const terrain = decodeTerrain(readFileSync('public/data/terrain.bin'));
  const height = (x: number, z: number) => sampleHeight(terrain, x, z);
  const rec = decodeTile(readFileSync('public/data/world/t_0_-2.bin')).buildings.find(b => b.id === 142216485)!;
  const levels = Array.from({ length: rec.p.length / 2 }, (_, i) => height(rec.p[2 * i], rec.p[2 * i + 1]));
  const info = { rec, base: Math.min(...levels), top: Math.max(...levels) + rec.h };
  const bottom = buildingBottom(info, height);
  const v = { bottom, top: info.top, p: rec.p };
  const eye = at(135, height(135, -561) + 1.7, -561);
  const ray = (d: number, pitch: number, volume = v) =>
    cameraBuildingRay(eye, at(135, eye.y + d * Math.sin(pitch), eye.z - d * Math.cos(pitch)), grid(volume));
  expect(containsBody({ info, bottom }, eye.x, eye.z, eye.y, height)).toBe(false);
  expect(containsBody({ info, bottom }, 135, -575, 14, height)).toBe(true);
  expect(ray(6, .25).distance).toBeCloseTo(6);
  for (const d of [27, 46]) {
    expect(ray(d, .78).hit).toBeCloseTo(15.176, 3);
    expect(ray(d, .78, { ...v, top: 12.3 }).distance).toBeCloseTo(d);
  }
});
