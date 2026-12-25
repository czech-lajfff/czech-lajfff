import { BatchedMesh } from 'three';
import { expect, it } from 'vitest';
import type { WorldManifest } from '../../src/data/types';
import { Buildings } from '../../src/world/Buildings';
import { IPR_LOD_RESERVE } from '../../src/world/workerProtocol';
import { buildLodGeometry, buildTileGeometry, type GeoArrays } from '../../src/world/buildingGeometry';
import { LOD_EAVE_BIAS } from '../../src/world/iprEavesWindows';
import type { IprRoof } from '../../src/world/iprRoof';

const rec = { id: 1, h: 12, p: Float32Array.of(0, 0, 10, 0, 10, 8, 0, 8) };
const gable: IprRoof['joins'][number] = { a: [0, 11, 0], b: [0, 13, 8], nx: -1, nz: 0 };
const riser: IprRoof['risers'][number] = { a: [4, 13, 0], b: [4, 13, 8], lowA: 10, lowB: 10, nx: 1, nz: 0 };
const plane: IprRoof['far'][number] = [[0, 11, 0], [4, 13, 8], [4, 13, 0]];
const iprRoof: IprRoof = {
  eave: 9, farJoins: [gable], farRisers: [riser], far: [plane],
  joins: [gable], risers: [riser], near: [plane], details: [], seamWidth: 0,
};
const info = { rec, base: 0, top: 12, iprRoof };
const rows = [{ b: rec, base: 0, tx: -2, tz: 3 }];
const base = () => buildLodGeometry(rows)!;
const ipr = () => buildLodGeometry(rows, undefined, true, new Map([[rec.id, info]]))!;

function extras(g: GeoArrays) {
  return Array.from({ length: g.position.length / 3 }, (_, i) => Array.from(g.extra.subarray(4 * i, 4 * i + 4)));
}

// Štít nad celou západní hranou přehled spojí s fasádou do pásu od paty −3 m.
// Místo příznaku výplně nese kótu okapu, okna nad ní zakáže shader LOD1.
const BAND = Math.fround(LOD_EAVE_BIAS + 9);

it('označí právě svislý stupeň v LOD1, štít spojí s fasádou a zachová obě souřadnice dlaždice', () => {
  const g = ipr();
  const band: number[][] = [];
  const marked = extras(g).map(([tx, tz, blind, rise], i) => {
    expect([tx, tz]).toEqual([-2, 3]);
    const ny = g.normal[3 * i + 1];
    expect(rise).toBe(ny > 0.3 && ny < 0.999 ? -1 - (g.position[3 * i + 1] - iprRoof.eave) : 0);
    if (!blind) return null;
    expect(g.normal[3 * i + 1]).toBe(0);
    if (blind === BAND) {
      band.push(Array.from(g.position.subarray(3 * i, 3 * i + 3)));
      return null;
    }
    expect(blind).toBe(1);
    return Array.from(g.position.subarray(3 * i, 3 * i + 3));
  }).filter(p => p !== null);
  expect(marked).toEqual([[4, 10, 0], [4, 10, 8], riser.b, riser.a]);
  expect(band).toEqual([[0, -3, 8], [0, -3, 0], gable.b, gable.a]);
  for (let i = 0; i < g.index.length; i += 3) {
    const flags = Array.from(g.index.subarray(i, i + 3), vertex => g.extra[4 * vertex + 2]);
    expect(new Set(flags).size).toBe(1);
  }
  expect(extras(base()).every(([, , blind]) => !blind)).toBe(true);
  const near = buildTileGeometry([info], () => false)!;
  const roofRises = (geo: GeoArrays) => extras(geo).flatMap(([, , , rise], i) =>
    geo.normal[3 * i + 1] > 0.3 && geo.normal[3 * i + 1] < 0.999 ? [rise] : []);
  expect(roofRises(g)).toEqual([-3, -5, -5]);
  expect(roofRises(near)).toEqual(roofRises(g));
  for (const point of marked) {
    expect(extras(near).some(([u, v, flag], i) => u === 0 && v === -1 && flag === 0 &&
      point.every((x, axis) => near.position[3 * i + axis] === x))).toBe(true);
  }
});

it('po výměně dlaždice používá stejnou dávku, RGB a prolnutí, po návratu fallbacku má povolená okna', () => {
  const initial = base(), replacement = ipr();
  const buildings = new Buildings({ tileSize: 500 } as WorldManifest);
  const capacity = { vertices: 2500, indices: 3300 };
  buildings.initLod(1, [capacity, capacity, capacity]);
  buildings.addLodTile(-2, 3, initial, [initial, initial], IPR_LOD_RESERVE);
  const [lod1, lod2, lod3] = buildings.lodGroup.children as BatchedMesh[];
  const color = lod1.geometry.getAttribute('color');
  const door = lod1.geometry.getAttribute('lodDoor');
  expect(color.array.byteLength).toBe(4 * capacity.vertices);
  expect(lod2.geometry.getAttribute('color').itemSize).toBe(3);
  expect(lod3.geometry.getAttribute('color').itemSize).toBe(3);
  expect(door.itemSize).toBe(1);
  const expectColors = (geo: GeoArrays) => {
    expect(lod1.geometry.getAttribute('color')).toBe(color);
    expect(lod1.geometry.getAttribute('lodDoor')).toBe(door);
    for (let i = 0; i < geo.position.length / 3; i++) {
      expect(Array.from(color.array.subarray(i * 4, i * 4 + 3))).toEqual(Array.from(geo.color.subarray(i * 3, i * 3 + 3)));
      expect(color.getW(i)).toBe(geo.extra[i * 4 + 2] === 1 ? 0 : 1);
    }
  };
  expectColors(initial);
  expect(buildings.upgradeIpr('-2,3', undefined, replacement)).toBe(true);
  expectColors(replacement);
  expect(buildings.upgradeIpr('-2,3', undefined, initial)).toBe(true);
  expectColors(initial);
});
