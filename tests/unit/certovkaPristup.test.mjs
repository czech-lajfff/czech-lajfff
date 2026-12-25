import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { Collision } from '../../src/world/Collision.ts';
import { RiverMask } from '../../src/world/river.ts';
import { Terrain } from '../../src/world/Terrain.ts';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { bands, nearest, survey } from '../offline/certovka-pristup.mjs';
import { certovkaClosed } from '../../src/vehicles/certovkaLimit.ts';

describe('Čertovka – omezení plavby od skutečného nástupu', () => {
  it('připustí mez 30 cm, vnořené intervaly i nepřímou cestu přes rejdu', () => {
    expect(bands([.3, 0], [])).toEqual([[0, .3]]);
    expect(bands([.301, 0], [])).toEqual([[0, 0], [.301, .301]]);
    const lock = { low: .2, high: .8, approaches: [{ level: 1 }] };
    expect(bands([1.25, .4, 0], [lock])).toEqual([[0, 1.25]]);
    expect(bands([1.25, .4, 0], [{ ...lock, approaches: [] }])).toEqual([[0, .8], [1.25, 1.25]]);
  });

  it('měří k hraně i k rohu, nikoliv ke středu nebo k první nalezené buňce', () => {
    const grid = {
      bbox: { minX: -4, minZ: -4 }, cell: 4, nx: 3, nz: 3,
      labels: [1, 0, 0, 0, 2, 1, 0, 0, 3],
    };
    const d = pool => nearest(grid, 3, 2, n => n === pool);
    expect(d(1)).toBe(1);
    expect(d(2)).toBe(0);
    expect(d(3)).toBeCloseTo(Math.sqrt(5));
    expect(d(4)).toBe(Infinity);
  });

  const { fixed, contest, target, targetPool, groups, locks, path } = survey();
  it('ve hře chybí přechod mezi 1,15 a 0 m i při povolení všech fází komor', () => {
    expect(target[0]).toBeCloseTo(-936.2);
    expect(target[1]).toBeCloseTo(43.1);
    expect(targetPool).toBe(3);
    expect(locks.map(s => s.kind)).toEqual(['smichov', 'manes', 'stvanice-mala', 'stvanice-velka']);
    expect(groups.map(g => g.map(v => +v.toFixed(2)))).toEqual([[-9.45, -9.45], [-4.4, 0], [1.15, 2.45]]);
  });
  it('výchozí místo každého plavidla leží na vodě; v pásmu Čertovky je jen člun u Čechova mostu', () => {
    const legacy = fixed.filter(v => v.kind === 'boat' || v.kind === 'paddle');
    const rentalCrafts = fixed.filter(v => v.kind === 'rowboat' || v.kind === 'paddleboard');
    expect(legacy.map(v => v.kind)).toEqual(['boat', 'boat', 'boat', ...Array(5).fill('paddle')]);
    expect(legacy.map(v => v.pool)).toEqual([1, 3, 2, 2, 2, 2, 2, 2]);
    expect(fixed.map(v => v.kind)).toEqual(['boat', 'boat', 'boat', ...Array(5).fill('paddle'), 'rowboat', 'paddleboard']);
    expect(rentalCrafts.map(v => v.pool)).toEqual([2, 1]);
    expect(rentalCrafts.every(v => v.pool > 0 && v.toBank < 10)).toBe(true);
    for (const v of [...fixed, contest]) expect(v.pool, `${v.kind} ${v.x} ${v.z}`).toBeGreaterThan(0);
    // u náplavky na dosah z břehu, trup (šířka 3,6 m) se dlažby nedotýká
    expect(legacy[1].toBank).toBeGreaterThan(1.8);
    expect(legacy[1].toBank).toBeLessThan(legacy[1].range);
    expect(contest).toMatchObject({ pool: 1, fee: 200, z: 1375 });
    for (const v of [...legacy, contest]) expect(v.sameBand).toBe(v === legacy[1]);
  });
  it('žádné plavidlo nestojí v domě ani hausbótu, člun je na vodě celým trupem a má kam vyplout', () => {
    const data = file => readFileSync('public/data/' + file), base = decodeBase(data('world/base.bin'));
    const terrain = new Terrain(decodeTerrain(data('terrain.bin')), base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
    const collision = new Collision(terrain, { deckAt: () => null, walls: [], navigationWalls: [], parapets: [] });
    const loaded = new Set();
    const load = (x, z) => {
      for (let i = Math.floor((x - 60) / 500); i <= Math.floor((x + 60) / 500); i++) for (let j = Math.floor((z - 60) / 500); j <= Math.floor((z + 60) / 500); j++) {
        const key = `${i},${j}`, file = 'public/data/world/' + tileFile(i, j);
        if (loaded.has(key) || !existsSync(file)) continue;
        loaded.add(key);
        // pata domu nejvýš na hladině, ať se hausbót nad dnem počítá jako překážka
        collision.addTile(key, decodeTile(readFileSync(file)).buildings.map(rec => {
          let low = terrain.waterLevelAt(x, z) - 1;
          for (let k = 0; k < rec.p.length; k += 2) low = Math.min(low, terrain.heightAt(rec.p[k], rec.p[k + 1]));
          return { rec, base: low + (rec.minH ?? 0), top: low + rec.h + 2 };
        }));
      }
    };
    for (const v of fixed) {
      load(v.x, v.z);
      expect(collision.resolve(v.x, v.z, v.range - 2.5, v.level - 0.5, 1.5).hit, `${v.kind} ${v.x} ${v.z}`).toBe(false);
      if (v.kind !== 'boat') continue;
      const hw = Math.sin(v.heading), hz = Math.cos(v.heading);
      /** celý trup (příď 3,3 m, záď 3,35 m, půl šířky 1,8 m) na vodě a mimo stěny */
      const free = d => [-3.35, -1.7, 0, 1.7, 3.3].every(f => {
        const x = v.x + hw * (d + f), z = v.z + hz * (d + f);
        return !collision.resolve(x, z, 1.8, v.level - 0.5, 1.5).hit && [-1.8, 0, 1.8].every(s => terrain.water.pool(x + hz * s, z - hw * s) === v.pool);
      });
      // člun u Kampy (úsek 2) míří 9 m k Staroměstskému jezu a musí se nejdřív otočit, viz docs/CERTOVKA-PRISTUP.md
      const ahead = v.pool === 2 ? 6 : 30;
      for (let d = 0; d <= ahead; d += 0.25) expect(free(d), `člun ${v.x.toFixed(1)} ${v.z.toFixed(1)} po ${d} m`).toBe(true);
    }
    // z dlažby nad hladinou se na člun u můstku dosáhne
    const pier = fixed.filter(v => v.kind === 'boat')[1];
    let reach = Infinity;
    for (let r = 2; r < 6; r += 0.1) for (let a = 0; a < 48; a++) {
      const g = collision.groundAt(pier.x + Math.cos(a * Math.PI / 24) * r, pier.z + Math.sin(a * Math.PI / 24) * r, 1e4);
      if (!g.water && g.y > 0.1) reach = Math.min(reach, r);
    }
    expect(reach).toBeLessThan(pier.range - 0.3);
  });
  it('motorový člun se z Vltavy pod nízký most Čertovky nedostane, z ramene ven ano', () => {
    /** pluje po přímce krokem 0,2 m; vrátí nejmenší vzdálenost středu od mostu a jestli doplul */
    const sail = (ax, az, bx, bz) => {
      const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.2);
      let near = Infinity, p = { x: ax, z: az };
      for (let i = 1; i <= n; i++) {
        const q = { x: ax + (bx - ax) * i / n, z: az + (bz - az) * i / n };
        if (certovkaClosed(p, q)) return { near, done: false };
        p = q; near = Math.min(near, Math.hypot(p.x - target[0], p.z - target[1]));
      }
      return { near, done: true };
    };
    for (const off of [-8, 0, 8]) {
      const into = sail(-885 + off, 12, -960 + off, 58);
      expect(into.done).toBe(false);
      expect(into.near).toBeGreaterThan(5 + 3); // příď 5 m, polovina mostu 3 m
    }
    expect(sail(-985, 72, -900, 22).done).toBe(false); // ani zevnitř pod most
    expect(sail(-936, 43, -890, 15).done).toBe(true); // kdo pod ním je, vypluje
    expect(sail(-846, 60, -846, 200).done).toBe(true); // Vltava vedle zůstává volná
  });
  it('u pevných plavidel na vodě se jen člun u náplavky dá půjčit rovnou z břehu', () => {
    const near = fixed.filter(v => (v.kind === 'boat' || v.kind === 'paddle') && v.toBank <= v.range);
    expect(near.map(v => v.pool)).toEqual([3]);
  });
  it('nejbližší člun k mostu je u Kampy, nad jezem', () => {
    const first = [...fixed.filter(v => v.kind === 'boat'), contest].sort((a, b) => a.toBridge - b.toBridge)[0];
    expect(first).toMatchObject({ kind: 'boat', fee: 300, range: 4.3, pool: 2 });
    expect(first.toBridge).toBeCloseTo(348.31);
    expect(first.toBank).toBeCloseTo(41.40);
    expect(first.toPool).toBeCloseTo(6.53);
    const [x, z, bx, bz] = path.p;
    const t = (309.3 - z) / (bz - z);
    expect(t).toBeGreaterThan(0);
    expect(t).toBeLessThan(1);
    expect(x + t * (bx - x)).toBeCloseTo(-557, 1);
  });
});
