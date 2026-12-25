import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { decodeBase, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { SparseRaster } from '../../src/world/sparseRaster.mjs';
import { gridSize, labelPools, rasterWater } from '../../src/world/riverPools.mjs';
import { RiverMask } from '../../src/world/river';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { WaterMask } from '../../src/world/heightfield';
// @ts-expect-error předloha bez typů
import * as dense from '../lib/denseRiver.mjs';

/** opakovatelná „náhodná“ čísla 0–1 */
function random(seed: number): () => number {
  return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
}

describe('řídký rastr po blocích', () => {
  it('drží stejné hodnoty jako plné pole a prázdné bloky nezabírají paměť', () => {
    const nx = 333, nz = 210, r = random(7), full = new Int16Array(nx * nz).fill(-1);
    const grid = new SparseRaster(nx, nz, Int16Array, -1);
    for (let n = 0; n < 4000; n++) {
      const i = Math.floor(r() * nx * 0.4) + nx * Math.floor(r() * nz), v = Math.floor(r() * 500) - 1;
      full[i] = v;
      grid.set(i, v);
    }
    grid.trim();
    expect(grid.dense()).toEqual(full);
    for (let i = 0; i < full.length; i++) if (grid.get(i) !== full[i]) throw new Error(`buňka ${i}`);
    let cells = 0;
    grid.forEach((i, v) => { cells++; expect(v).toBe(full[i]); });
    expect(cells).toBe(full.filter((v) => v !== -1).length);
    expect(grid.data.length).toBeLessThan(full.length * 0.6);
    // zápis po uvolnění rezervy
    grid.put(nx - 1, nz - 1, 9);
    expect(grid.at(nx - 1, nz - 1)).toBe(9);
    expect(grid.at(nx - 2, nz - 1)).toBe(-1);
  });

  it('úseky řeky vyjdou stejně jako v plném poli i s úniky a chybějícími semínky', () => {
    const cell = 4, r = random(41);
    let leaks = 0, missing = 0;
    for (let n = 0; n < 60; n++) {
      const bbox = { minX: -130, minZ: 50, maxX: -130 + 300 + r() * 500, maxZ: 50 + 200 + r() * 500 };
      const w = bbox.maxX - bbox.minX, h = bbox.maxZ - bbox.minZ, { nx, nz } = gridSize(bbox, cell);
      const mask = new Uint8Array(nx * nz);
      for (let k = 0; k < 14; k++) {
        const x0 = Math.floor(r() * nx), z0 = Math.floor(r() * nz), sx = 1 + Math.floor(r() * nx / 2), sz = 1 + Math.floor(r() * nz / 5);
        for (let z = z0; z < Math.min(nz, z0 + sz); z++) for (let x = x0; x < Math.min(nx, x0 + sx); x++) mask[z * nx + x] = 1;
      }
      const at = () => [bbox.minX + r() * w, bbox.minZ + r() * h];
      const cuts = Array.from({ length: 5 }, () => ({ p: [...at(), ...at(), ...at()], ext: r() * 12 }));
      const seeds = Array.from({ length: 5 }, (_, pool) => { const [x, z] = at(); return { x, z, pool }; });
      const a = labelPools(mask, bbox, cell, cuts, seeds), b = dense.labelPools(mask, bbox, cell, cuts, seeds);
      expect(Buffer.compare(a.labels, b.labels)).toBe(0);
      expect([a.leaks, a.missing]).toEqual([b.leaks, b.missing]);
      leaks += b.leaks.length;
      missing += b.missing.length;
    }
    expect(leaks).toBeGreaterThan(0);
    expect(missing).toBeGreaterThan(0);
  });
});

describe('voda dnešního města', () => {
  const read = (name: string) => readFileSync(new URL(`../../public/data/${name}`, import.meta.url));
  const base = decodeBase(unpackWorldSync(read('world/base.bin')));
  const river = readRiver();
  const areas = base.water.filter((a) => a.k === 'water');
  const full: Uint8Array = dense.rasterWater(river.bbox, river.cell, areas);

  it('maska vody a úseky řeky jsou bit po bitu shodné s plným polem', () => {
    expect(Buffer.compare(rasterWater(river.bbox, river.cell, areas), full)).toBe(0);
    const seeds = river.pools.flatMap((p, pool) => p.seeds.map(([x, z]) => ({ x, z, pool })));
    const labels: Uint8Array = dense.labelPools(full, river.bbox, river.cell, river.cuts, seeds).labels;
    const mask = new RiverMask(base.water, river, base.bbox);
    expect(Buffer.compare(mask.labels, labels)).toBe(0);
    let wrong = 0;
    for (let iz = 0; iz < mask.nz; iz++) for (let ix = 0; ix < mask.nx; ix++)
      if (mask.pool(river.bbox.minX + (ix + 0.5) * river.cell, river.bbox.minZ + (iz + 0.5) * river.cell) !== labels[iz * mask.nx + ix]) wrong++;
    expect(wrong).toBe(0);
  });

  it('masky vody drží jen zlomek plného pole', () => {
    const mask = new RiverMask(base.water, river, base.bbox), water = new WaterMask(base.bbox, 4, base.water);
    for (const grid of [mask.grid, water.grid]) expect(grid.data.byteLength + grid.dir.byteLength).toBeLessThan(full.length / 4);
  });
});
