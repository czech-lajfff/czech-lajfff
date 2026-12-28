import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeBase } from '../../src/data/worldCodec.mjs';
import { rasterRings } from '../../src/world/riverPools.mjs';

type Box = { minX: number; minZ: number; maxX: number; maxZ: number };
/** průchod všemi hranami pro každý řádek: vzor, se kterým se musí shodnout buňky i jejich pořadí */
function every(rings: ArrayLike<number>[], bbox: Box, cell: number, nx: number, nz: number): number[] {
  const out: number[] = [];
  let z0 = Infinity, z1 = -Infinity, x0 = Infinity, x1 = -Infinity;
  for (const r of rings) for (let i = 0; i < r.length; i += 2) { x0 = Math.min(x0, r[i]); x1 = Math.max(x1, r[i]); z0 = Math.min(z0, r[i + 1]); z1 = Math.max(z1, r[i + 1]); }
  const ix0 = Math.max(0, Math.floor((x0 - bbox.minX) / cell)), ix1 = Math.min(nx - 1, Math.ceil((x1 - bbox.minX) / cell));
  const iz0 = Math.max(0, Math.floor((z0 - bbox.minZ) / cell)), iz1 = Math.min(nz - 1, Math.ceil((z1 - bbox.minZ) / cell));
  for (let iz = iz0; iz <= iz1; iz++) {
    const z = bbox.minZ + (iz + 0.5) * cell, xs: number[] = [];
    for (const r of rings) for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2)
      if ((r[i + 1] > z) !== (r[j + 1] > z)) xs.push(r[i] + ((z - r[i + 1]) / (r[j + 1] - r[i + 1])) * (r[j] - r[i]));
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2)
      for (let ix = Math.max(ix0, Math.ceil((xs[k] - bbox.minX) / cell - 0.5)); ix <= Math.min(ix1, Math.floor((xs[k + 1] - bbox.minX) / cell - 0.5)); ix++) out.push(iz * nx + ix);
  }
  return out;
}
function same(rings: ArrayLike<number>[], bbox: Box, cell: number): number {
  const nx = Math.ceil((bbox.maxX - bbox.minX) / cell), nz = Math.ceil((bbox.maxZ - bbox.minZ) / cell), got: number[] = [];
  rasterRings(rings, bbox, cell, nx, nz, (i) => got.push(i));
  const want = every(rings, bbox, cell, nx, nz);
  expect(got.length).toBe(want.length);
  expect(got.findIndex((v, n) => v !== want[n])).toBe(-1);
  return got.length;
}

describe('rasterRings s aktivními hranami', () => {
  it('všechny vodní plochy vydaných dat dávají tytéž buňky ve stejném pořadí', () => {
    const base = decodeBase(readFileSync('public/data/world/base.bin'));
    const bbox = JSON.parse(readFileSync('public/data/world/index.json', 'utf8')).bbox as Box;
    let cells = 0;
    for (const a of base.water) cells += same([a.p, ...(a.holes ?? [])], bbox, 4);
    expect(cells).toBeGreaterThan(100_000);
  }, 60_000);

  it('vodorovné hrany, vrcholy na středu řádku, díry a obrys přes okraj mřížky', () => {
    const bbox = { minX: 0, minZ: 0, maxX: 64, maxZ: 64 };
    same([[-10, -10, 80, -10, 80, 80, -10, 80]], bbox, 4);
    same([[2, 2, 62, 2, 62, 30, 34, 30, 34, 62, 2, 62], [10, 10, 26, 10, 18, 26]], bbox, 4);
    let seed = 3;
    const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    for (let n = 0; n < 200; n++)
      same([Array.from({ length: 2 * (3 + (n % 9)) }, () => Math.round(rnd() * 80 - 8) * (n % 2 ? 1 : 0.5 + rnd()))], bbox, n % 3 ? 4 : 2);
  });
});
