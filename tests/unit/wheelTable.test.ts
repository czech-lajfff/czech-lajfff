import { expect, it } from 'vitest';
import { CAR_BODIES } from '../../src/vehicles/carSpecs';
import { COACHES } from '../../src/vehicles/ultra/coachTypes';
import { packCoach, packShell, unpackMesh, wheelTable, type PackedShell } from '../../src/vehicles/ultra/shellPack';

it('vrchol nese na kartě jen řádek tabulky kol a ta vrátí přesně stejný střed i kód', () => {
  const shells: PackedShell[] = [];
  for (const body of CAR_BODIES) if (body !== 'wasteTruck') shells.push(packShell(body, 'near'), packShell(body, 'far'));
  for (const key of Object.keys(COACHES)) shells.push(packCoach(key, 'mid'));
  const table = wheelTable.image.data as Float32Array;
  let wrong = 0, moving = 0;
  for (const s of shells) for (const m of [s.solid, s.glass]) {
    const g = unpackMesh(m), info = g.getAttribute('aInfo');
    expect(g.getAttribute('aWheel')).toBeUndefined();
    for (let i = 0; i < info.count; i++) {
      const row = info.getW(i);
      if (row) moving++;
      for (let c = 0; c < 4; c++) if (table[row * 4 + c] !== Math.fround(Math.max(m.aWheel[i * 4 + c] / 32767, -1))) wrong++;
    }
  }
  expect(wrong).toBe(0);
  expect(moving).toBeGreaterThan(1000);
}, 200_000);
