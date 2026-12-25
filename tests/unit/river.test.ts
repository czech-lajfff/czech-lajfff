// Úseky hladiny Vltavy mezi jezy (#31): rastr úseků (sdílený pipeline i hrou), rozřezání vody podél jezů,
// přepad a pravidla pro rybníky.
import { describe, it, expect } from 'vitest';
import type { AreaRec } from '../../src/data/types';
import { rasterWater, labelPools, extendLine, rasterLine, gridSize } from '../../src/world/riverPools.mjs';
import {
  RiverMask, cutConvex, splitByCuts, piecePool, weirGeometry, cutSegments, polyCenter,
  TROJA_COMPETITION_LENGTH_M, type RiverData,
} from '../../src/world/river';
import { WaterMask, waterLevelOf } from '../../src/world/heightfield';

const bbox = { minX: 0, minZ: 0, maxX: 400, maxZ: 600 };
const ring = (x0: number, z0: number, x1: number, z1: number) => new Float32Array([x0, z0, x1, z0, x1, z1, x0, z1]);
/** řeka: pás 100–300 × 0–600 s ostrovem; rybník mimo řeku vpravo */
const river: AreaRec = { id: 1, k: 'water', p: ring(100, 0, 300, 600), holes: [ring(180, 400, 220, 450)] };
const pond: AreaRec = { id: 2, k: 'water', p: ring(340, 100, 380, 140) };
/** jez napříč řekou v z = 300 (od břehu k břehu) */
const weir = { name: 'jez', kind: 'weir' as const, ext: 6, p: [100, 300, 300, 300] };
const data: RiverData = {
  datum: 185.1,
  bbox,
  cell: 4,
  pools: [
    { id: 'horni', name: 'nad jezem', level: 2, asl: 187.1, dem: 187.1, seeds: [[200, 500]] },
    { id: 'dolni', name: 'pod jezem', level: 0, asl: 185.1, dem: 185.1, seeds: [[200, 100]] },
  ],
  cuts: [weir],
};

describe('rastr úseků řeky (riverPools.mjs)', () => {
  it('maska vody je shodná s dřívější WaterMask (díry, okraje)', () => {
    const m = rasterWater(bbox, 4, [river, pond]);
    const old = new WaterMask(bbox, 4, [river, pond]);
    expect(Array.from(m)).toEqual(Array.from(old.grid.dense()));
  });

  it('jez rozdělí řeku na dva úseky, rybník mimo řeku zůstane 0', () => {
    const mask = rasterWater(bbox, 4, [river, pond]);
    const r = labelPools(mask, bbox, 4, data.cuts, data.pools.flatMap((p, k) => p.seeds.map(([x, z]) => ({ x, z, pool: k }))));
    const at = (x: number, z: number) => r.labels[Math.floor(z / 4) * r.nx + Math.floor(x / 4)];
    expect(r.leaks).toEqual([]);
    expect(r.missing).toEqual([]);
    expect(at(200, 500)).toBe(1);
    expect(at(150, 100)).toBe(2);
    expect(at(200, 425)).toBe(0); // ostrov
    expect(at(360, 120)).toBe(0); // rybník
    // buňky bariéry převezme horní (první) úsek
    expect(at(200, 301)).toBe(1);
    // každá buňka vody řeky má úsek
    let unl = 0;
    for (let i = 0; i < mask.length; i++) if (mask[i] && !r.labels[i] && !(i % r.nx >= 85 && i % r.nx < 95)) unl++;
    expect(unl).toBe(0);
  });

  it('chybějící řez (průsak) se ohlásí', () => {
    const mask = rasterWater(bbox, 4, [river]);
    const short = [{ p: [100, 300, 250, 300], ext: 0 }]; // nedosáhne k pravému břehu
    const r = labelPools(mask, bbox, 4, short, [{ x: 200, z: 500, pool: 0 }, { x: 200, z: 100, pool: 1 }]);
    expect(r.leaks.length).toBe(1);
    expect(r.leaks[0]).toMatchObject({ a: 1, b: 0 });
  });

  it('semínko mimo vodu je „missing“, komora mezi vraty převezme horní úsek', () => {
    const mask = rasterWater(bbox, 4, [river]);
    const cuts = [{ p: [100, 300, 300, 300] }, { p: [100, 340, 300, 340] }];
    const r = labelPools(mask, bbox, 4, cuts, [{ x: 200, z: 500, pool: 0 }, { x: 200, z: 100, pool: 1 }, { x: 20, z: 20, pool: 1 }]);
    expect(r.missing).toEqual([1]);
    expect(r.labels[Math.floor(320 / 4) * r.nx + 50]).toBe(1);
  });

  it('prodloužení a vypálení čáry (8souvislý řetěz)', () => {
    expect(extendLine([0, 0, 10, 0], 5)).toEqual([-5, 0, 0, 0, 10, 0, 15, 0]);
    const { nx, nz } = gridSize(bbox, 4);
    const cells = new Set<number>();
    rasterLine([0, 0, 40, 40], bbox, 4, nx, nz, (i) => cells.add(i));
    for (const i of cells) {
      const x = i % nx, z = Math.floor(i / nx);
      expect([...cells].some((j) => j !== i && Math.max(Math.abs((j % nx) - x), Math.abs(Math.floor(j / nx) - z)) === 1)).toBe(true);
    }
  });
});

describe('voda po úsecích ve hře (river.ts)', () => {
  const mask = new RiverMask([river, pond], data, bbox);

  it('maska: úsek, hladina a okolí', () => {
    expect(mask.levelAt(200, 500)).toBe(2);
    expect(mask.levelAt(200, 100)).toBe(0);
    expect(mask.isWater(360, 120)).toBe(false); // rybník není řeka
    expect(mask.isWater(50, 50)).toBe(false);
    expect(mask.poolNear(96, 100, 3)).toBe(2); // kousek na břehu → nejbližší voda
  });

  it('bez river.json: celá voda v úrovni Vltavy je jeden úsek v y = 0', () => {
    const legacy = new RiverMask([river, pond], null, bbox, [river]);
    expect(legacy.levelAt(200, 500)).toBe(0);
    expect(legacy.isWater(200, 500)).toBe(true);
    expect(legacy.isWater(360, 120)).toBe(false);
  });

  it('konvexní kus se rozřízne jen tam, kde úsečka zasahuje dovnitř', () => {
    const tri = [100, 0, 300, 600, 100, 600];
    const parts = cutConvex(tri, [100, 300, 300, 300])!;
    expect(parts).not.toBeNull();
    const zs = (p: number[]) => p.filter((_, i) => i % 2);
    expect(Math.max(...zs(parts[1]))).toBeLessThanOrEqual(300 + 1e-6);
    expect(Math.min(...zs(parts[0]))).toBeGreaterThanOrEqual(300 - 1e-6);
    // úsečka mimo trojúhelník (přímka by ho protla) → nic
    expect(cutConvex(tri, [400, 300, 500, 300])).toBeNull();
  });

  it('trojúhelníky přes jez se rozdělí a každý kus dostane hladinu svého úseku', () => {
    const segs = cutSegments(data.cuts);
    const out: number[][] = [];
    splitByCuts([100, 0, 300, 0, 300, 600], segs, out);
    splitByCuts([100, 0, 300, 600, 100, 600], segs, out);
    expect(out.length).toBe(4);
    for (const pc of out) {
      const pool = piecePool(mask, pc, segs);
      const zs = pc.filter((_, i) => i % 2);
      const above = Math.min(...zs) >= 300 - 1e-6; // jih = vyšší z = horní voda
      expect(mask.levels[pool]).toBe(above ? 2 : 0);
    }
  });

  it('kratší pěna mění jen délku pásu pod přepadem', () => {
    const short = new RiverMask([river, pond], {
      ...data,
      cuts: data.cuts.map(cut => ({ ...cut, name: 'Čertovka (jez u Velkopřevorského mlýna)' })),
    }, bbox);
    expect(short.labels).toEqual(mask.labels);
    const before = weirGeometry(mask), after = weirGeometry(short);
    expect(after).toHaveLength(before.length);
    let ends = 0;
    for (let i = 0; i < before.length; i += 4) {
      if (before[i + 3] === 3) {
        expect(after[i + 2] - before[i + 2]).toBeCloseTo(9 - 2.4);
        ends++;
      } else {
        expect(after.slice(i, i + 4)).toEqual(before.slice(i, i + 4));
      }
    }
    expect(ends).toBeGreaterThan(0);
  });

  it('přepad: pás z horní hladiny dolů po proudu, pěna na dolní vodě', () => {
    const g = weirGeometry(mask);
    expect(g.length % 4).toBe(0);
    expect(g.length / 4 / 6).toBeGreaterThan(50); // čtverce po 2 m přes 200 m
    let topOk = true, foamZ = true;
    for (let i = 0; i < g.length; i += 4) {
      const [, y, z, f] = g.slice(i, i + 4);
      if (f === 1 && Math.abs(y - 2) > 1e-6) topOk = false;
      if (f >= 2 && z > 300 + 1e-6) foamZ = false; // pěna jen po proudu (k nižší hladině, sever = menší z)
    }
    expect(topOk).toBe(true);
    expect(foamZ).toBe(true);
  });

  it('přepad: metry podél hrany a po spádu na sebe navazují přes lom i u paty', () => {
    const way: number[] = [], g = weirGeometry(mask, undefined, undefined, way), seen = new Map<string, number[]>();
    expect(way.length / 2).toBe(g.length / 4);
    for (let i = 0; i < g.length / 4; i++) {
      const [x, , z, f] = g.slice(i * 4, i * 4 + 4), q = way.slice(i * 2, i * 2 + 2), key = `${x.toFixed(3)},${z.toFixed(3)},${f}`;
      if (f < 1) { expect(q).toEqual([0, 0]); continue; }
      if (f === 1) expect(q[1]).toBe(0); else expect(q[1]).toBeGreaterThan(1.5);
      const same = seen.get(key) ?? q;
      expect(q[0]).toBeCloseTo(same[0], 6);
      expect(q[1]).toBeCloseTo(same[1], 6);
      seen.set(key, same);
    }
  });
});

describe('rybníky (waterLevelOf)', () => {
  const flat = (h: number) => ({ x0: -100, z0: -100, cell: 10, nx: 31, nz: 31, waterLevelAsl: 185, heights: new Float32Array(31 * 31).fill(h) });
  const w: AreaRec = { id: 3, k: 'water', p: ring(0, 0, 50, 50) };
  it('s úseky řeky má nízko položený rybník vlastní hladinu (ne y = 0 nad okolím)', () => {
    expect(waterLevelOf(w, flat(-5), false)).toBeCloseTo(-4.75, 3);
    expect(waterLevelOf(w, flat(-5))).toBe(0); // starší data bez river.json
    expect(waterLevelOf(w, flat(30), false)).toBeCloseTo(30.25, 3);
  });
});

describe('river polyCenter', () => {
  it('průměr jednoho nebo dvou vrcholů je jejich střed', () => {
    expect(polyCenter([10, 20])).toEqual([10, 20]);
    expect(polyCenter([0, 0, 30, 40])).toEqual([15, 20]);
  });

  it('průměr vrcholů čtverce a trojúhelníku', () => {
    expect(polyCenter([100, 0, 300, 0, 300, 600, 100, 600])).toEqual([200, 300]);
    const [x, z] = polyCenter([0, 0, 30, 0, 0, 40]);
    expect(x).toBe(10);
    expect(z).toBeCloseTo(40 / 3, 12);
  });

  it('uzavírací duplicitní vrchol průměr posune, nejde o plošný těžištní střed', () => {
    // Čtverec 10×10 s opakovaným prvním vrcholem na konci: průměr pěti vrcholů je (4, 4), ne střed (5, 5).
    expect(polyCenter([0, 0, 10, 0, 10, 10, 0, 10, 0, 0])).toEqual([4, 4]);
  });

  it('prázdný polygon bez stráže vrací NaN v obou souřadnicích', () => {
    const [x, z] = polyCenter([]);
    expect(x).toBeNaN();
    expect(z).toBeNaN();
  });

  it('délka trojské soutěžní dráhy je 300 m', () => {
    expect(TROJA_COMPETITION_LENGTH_M).toBe(300);
  });
});
