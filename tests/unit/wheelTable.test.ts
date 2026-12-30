import { expect, it, vi } from 'vitest';
import { CAR_BODIES } from '../../src/vehicles/carSpecs';
import { COACHES } from '../../src/vehicles/ultra/coachTypes';
import { PLANE_KEY } from '../../src/vehicles/ultra/planeCabin';
import { packBoat, packCab, packCoach, packFleet, packPlane, packShell, unpackMesh, wheelTable, type PackedMesh, type PackedShell } from '../../src/vehicles/ultra/shellPack';
import { WORK_CABS, type WorkCab } from '../../src/vehicles/ultra/workCabs';

const copyMesh = (m: PackedMesh): PackedMesh => ({
  position: m.position.slice(),
  normal: m.normal.slice(),
  uv: m.uv.slice(),
  aInfo: m.aInfo.slice(),
  wheels: m.wheels.slice(),
  index: m.index.slice(),
});

it('všechny druhy vozidel zakódují čtveřice do aInfo[3] a sdílené tabulky wheelTable přes dvě dávky bez rozdílu', () => {
  const first: PackedShell[] = [];
  for (const body of CAR_BODIES) if (body !== 'wasteTruck') first.push(packShell(body, 'near'), packShell(body, 'far'));
  for (const cab of Object.keys(WORK_CABS) as WorkCab[]) first.push(packCab(cab));
  first.push(packBoat('near'), packPlane(PLANE_KEY, 'near'));

  const second: PackedShell[] = [];
  for (const key of Object.keys(COACHES)) second.push(packCoach(key, 'mid'));

  // Reference před sloučením a rozbalením: každému vrcholu uložíme původní 4×Int16 čtveřici.
  const refBatch1 = packFleet(first);
  const refBatch2 = packFleet(second);
  const snapshotQuads = (m: PackedMesh): Int16Array => {
    const n = m.aInfo.length / 4, out = new Int16Array(n * 4);
    for (let i = 0; i < n; i++) {
      const r = m.aInfo[i * 4 + 3];
      for (let c = 0; c < 4; c++) out[i * 4 + c] = m.wheels[r * 4 + c];
    }
    return out;
  };

  const table = wheelTable.image.data as Float32Array;
  // Řádek 0 musí vždy zůstat samé nuly.
  expect(Array.from(table.slice(0, 4))).toEqual([0, 0, 0, 0]);

  let wrong = 0, moving = 0, oldBytes = 0, newBytes = 0;
  for (const batch of [refBatch1, refBatch2]) {
    for (const part of [batch.solid.mesh, batch.glass.mesh]) {
      const expected = snapshotQuads(part);
      const count = part.aInfo.length / 4;
      oldBytes += count * 4 * 2;
      newBytes += part.wheels.byteLength;
      const g = unpackMesh(copyMesh(part)), info = g.getAttribute('aInfo');
      expect(g.getAttribute('aWheel')).toBeUndefined();
      for (let i = 0; i < info.count; i++) {
        const row = info.getW(i);
        if (row) moving++;
        for (let c = 0; c < 4; c++) {
          if (table[row * 4 + c] !== Math.fround(Math.max(expected[i * 4 + c] / 32767, -1))) wrong++;
        }
      }
    }
  }
  expect(Array.from(table.slice(0, 4))).toEqual([0, 0, 0, 0]);
  expect(wrong).toBe(0);
  expect(moving).toBeGreaterThan(1000);
  expect(newBytes).toBeLessThan(oldBytes / 100);
}, 200_000);

it('překročení meze 255 řádků vyhodí chybu v packFleet i v unpackMesh a ponechá data beze změny', async () => {
  const mk = (rows: number, start = 1): PackedShell => {
    const wheels = new Int16Array((rows + 1) * 4);
    for (let r = 1; r <= rows; r++) wheels[r * 4 + 3] = start + r - 1;
    const mesh: PackedMesh = {
      position: new Float32Array(3), normal: new Int16Array(2), uv: new Float32Array(2),
      aInfo: new Uint8Array([0, 0, 0, 1]), wheels, index: new Uint32Array(0),
    };
    return { body: 'test', level: 'far', solid: mesh, glass: copyMesh({ ...mesh, wheels: new Int16Array(4) }) };
  };

  expect(() => packFleet([mk(130, 1), mk(130, 131)])).toThrow('vozidla Ultra: tabulka kol je plná');

  vi.resetModules();
  const fresh = await import('../../src/vehicles/ultra/shellPack');
  fresh.unpackMesh(mk(200, 1).solid);
  const overflowing = mk(60, 201).solid;
  const origInfo = overflowing.aInfo.slice();
  const origWheels = overflowing.wheels.slice();
  const origTable = (fresh.wheelTable.image.data as Float32Array).slice();
  expect(() => fresh.unpackMesh(overflowing)).toThrow('vozidla Ultra: tabulka kol je plná');
  expect(Array.from(overflowing.aInfo)).toEqual(Array.from(origInfo));
  expect(Array.from(overflowing.wheels)).toEqual(Array.from(origWheels));
  expect(Array.from(fresh.wheelTable.image.data as Float32Array)).toEqual(Array.from(origTable));
});

it('opakované unpackMesh na stejná data (i po jiné dávce mezi tím) vrátí totožné čtveřice', async () => {
  vi.resetModules();
  const fresh = await import('../../src/vehicles/ultra/shellPack');
  const first = fresh.packFleet([fresh.packShell('sedan', 'far')]).solid.mesh;
  const other = fresh.packFleet([fresh.packShell('hatchback', 'far')]).solid.mesh;
  const table = fresh.wheelTable.image.data as Float32Array;
  const decode = (m: PackedMesh) => {
    const n = m.aInfo.length / 4, out = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const r = m.aInfo[i * 4 + 3];
      for (let c = 0; c < 4; c++) out[i * 4 + c] = table[r * 4 + c];
    }
    return out;
  };
  fresh.unpackMesh(first);
  const afterFirst = decode(first);
  const rowsFirst = first.aInfo.slice();
  fresh.unpackMesh(other);
  fresh.unpackMesh(first);
  expect(Array.from(first.aInfo)).toEqual(Array.from(rowsFirst));
  expect(Array.from(decode(first))).toEqual(Array.from(afterFirst));
});
