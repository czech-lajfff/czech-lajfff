import { BatchedMesh } from 'three';
import { expect, it } from 'vitest';
import type { WorldManifest } from '../../src/data/types';
import { Buildings } from '../../src/world/Buildings';
import { IPR_LOD_RESERVE } from '../../src/world/workerProtocol';
import { buildLodGeometry } from '../../src/world/buildingGeometry';
import { clippedIprRow, LOD_EAVE_BIAS } from '../../src/world/iprEavesWindows';
import type { IprRoof } from '../../src/world/iprRoof';

it('označí pouze nepatrný začátek okna, číslo řady platí i pod nulou', () => {
  expect(clippedIprRow(100.51, 109.60)).toBe(160);
  expect(clippedIprRow(0, .8)).toBe(0); // bez celé spodní řady
  expect(clippedIprRow(-4, .8)).toBe(128);
  expect(clippedIprRow(-7, -2.6)).toBe(127);
  expect(clippedIprRow(0, 109.513)).toBe(0);
  expect(clippedIprRow(0, 109.711)).toBe(160);
  expect(clippedIprRow(0, 109.712)).toBe(0);
  expect(clippedIprRow(0, 111.49)).toBe(0);
  expect(clippedIprRow(106.12, 109.60)).toBe(0);
  expect(clippedIprRow(0, 127 * 3.4 + .8)).toBe(0);
  expect(clippedIprRow(-500, -128 * 3.4 + .8)).toBe(0);
  expect(clippedIprRow(0, NaN)).toBe(0);
});

const rec = { id: 77, p: Float32Array.of(0, 0, 8, 0, 8, 6, 0, 6), h: 12 };
const other = { ...rec, id: 78, p: Float32Array.of(8, 0, 12, 0, 12, 6, 8, 6) };
const wall: IprRoof['joins'][number] = { a: [0, 110, 0], b: [0, 111, 6], nx: -1, nz: 0 };
const roof: IprRoof = { eave: 109.6, near: [], joins: [wall], risers: [],
  far: [[[0, 110, 0], [0, 111, 6], [8, 110, 6]]], farJoins: [wall], farRisers: [], details: [], seamWidth: 0 };
const rows = [rec, other].map(b => ({ b, base: 100, tx: -1, tz: 2 }));
const geometry = (eave: number) => buildLodGeometry(rows, undefined, true,
  new Map([[rec.id, { rec, base: 100, top: 112, iprRoof: { ...roof, eave } }]]))!;

// Západní štít leží celý nad okapem: přehled ho spojí s fasádou do pásu
// (vrcholy 12–15) s kótou okapu v extra.z. Kód řady platí pro celý pás,
// okna nad okapem zakáže shader podle kóty.
const BAND = Math.fround(LOD_EAVE_BIAS + 109.6);

it('neoznačuje střechu, slepé výplně ani běžný sousední dům', () => {
  const mesh = geometry(109.6);
  for (let i = 0; i < mesh.position.length / 3; i++) {
    const ny = mesh.normal[3 * i + 1];
    const roofRise = ny > 0.3 && ny < 0.999 ? -1 - (mesh.position[3 * i + 1] - roof.eave) : 0;
    expect([...mesh.extra.slice(i * 4, i * 4 + 4)]).toEqual([-1, 2, i >= 12 && i < 16 ? BAND : 0,
      i < 16 ? 160 : Math.fround(roofRise)]);
  }
  expect(geometry(109.8).extra.every((v, i) => i % 4 !== 3 || v <= 0)).toBe(true);
});

it('při výměně dlaždice zachová dávku, RGB a prolnutí, po návratu obnoví běžné povolení', () => {
  const buildings = new Buildings({ tileSize: 500 } as WorldManifest);
  const original = buildLodGeometry(rows)!;
  buildings.initLod(1, [{ vertices: 2500, indices: 3300 }]);
  buildings.addLodTile(-1, 2, original, [], IPR_LOD_RESERVE);
  const batch = buildings.lodGroup.children[0] as BatchedMesh;
  const { color, lodDoor } = batch.geometry.attributes;
  for (const data of [geometry(109.6), original]) {
    expect(buildings.upgradeIpr('-1,2', undefined, data)).toBe(true);
    expect(batch.geometry.attributes.color).toBe(color);
    expect(batch.geometry.attributes.lodDoor).toBe(lodDoor);
    expect(color.array.byteLength).toBe(10000);
    for (let i = 0; i < data.position.length / 3; i++) {
      expect([...color.array.slice(4 * i, 4 * i + 3)]).toEqual([...data.color.slice(i * 3, i * 3 + 3)]);
      expect(color.array[4 * i + 3]).toBe(data === original ? 255 : i < 16 ? 160 : 255);
      // Kóta okapu pásu jen ve svislé složce normály svislé stěny.
      const band = data !== original && i >= 12 && i < 16;
      const ny = data.normal[3 * i + 1];
      const rise = data.extra[4 * i + 3];
      const normalY = rise < 0 ? Math.fround(ny * (rise - 3)) : ny;
      // Normály bloků jsou v Int8, kóta okapu ve dvou složkách (packLodNormals).
      const n = batch.geometry.attributes.normal.array, w = n[4 * i + 3];
      expect(w < 0).toBe(band);
      if (band) expect(Math.abs(((n[4 * i + 1] + 127) * 127 - w - 1) * 0.02 - 40 - (BAND - 64))).toBeLessThanOrEqual(0.02);
      else if (rise >= 0) expect(Math.abs(batch.geometry.attributes.normal.getY(i) - normalY)).toBeLessThanOrEqual(1 / 127);
    }
  }
});
