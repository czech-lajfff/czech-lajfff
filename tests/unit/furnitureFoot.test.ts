import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { clearRailway, separateBenches } from '../../src/city/furnitureFoot';
import { decodeTile, FURN_KINDS } from '../../src/data/worldCodec.mjs';

const BENCH = FURN_KINDS.indexOf('bench'), BASKET = FURN_KINDS.indexOf('waste_basket');
const xs = (f: Float32Array) => Array.from({ length: f.length / 4 }, (_, i) => +f[i * 4].toFixed(2));

describe('překrývající se lavičky', () => {
  it('z řady bodů po 1,2 m zůstane každá druhá, ostatní mobiliář se nemění', () => {
    const f = Float32Array.from([0, 0, BENCH, 0, 1.2, 0, BENCH, 0, 1.2, 0, BASKET, 0, 2.4, 0, BENCH, Math.PI, 3.6, 0, BENCH, 0]);
    const out = separateBenches(f)!;
    expect(xs(out)).toEqual([0, 1.2, 2.4]); expect(out[6]).toBe(BASKET);
  });

  it('lavičky vedle sebe, zády k sobě a do rohu zůstávají', () => {
    const q = Math.PI / 2;
    for (const f of [[0, 0, BENCH, 0, 1.7, 0, BENCH, 0], [0, 0, BENCH, 0, 0, -0.6, BENCH, Math.PI], [0, 0, BENCH, 0, 1.1, 0.8, BENCH, q]]) {
      const a = Float32Array.from(f); expect(separateBenches(a)).toBe(a);
    }
    // křížem přes sebe ale ne
    expect(separateBenches(Float32Array.from([0, 0, BENCH, 0, 0.3, 0.2, BENCH, q]))).toHaveLength(4);
    expect(separateBenches(undefined)).toBeUndefined();
  });

  it('ve skutečných datech ubyde jen malá část laviček a žádné dvě v řadě nejsou blíž než 1,5 m', () => {
    let before = 0, after = 0, near = 0;
    for (const name of readdirSync('public/data/world').filter((n) => /^t_-?[01]_-?[0-3]\.bin$/.test(n))) {
      const f = decodeTile(readFileSync(`public/data/world/${name}`)).furn, out = separateBenches(f);
      if (!f || !out) continue;
      const list = (a: Float32Array) => { const b: number[][] = []; for (let i = 0; i < a.length; i += 4) if (a[i + 2] === BENCH) b.push([a[i], a[i + 1], a[i + 3]]); return b; };
      const kept = list(out); before += list(f).length; after += kept.length;
      kept.forEach((a, i) => kept.slice(i + 1).forEach((b) => {
        const dx = b[0] - a[0], dz = b[1] - a[1], along = Math.abs(dx * Math.cos(a[2]) - dz * Math.sin(a[2])), across = Math.abs(dx * Math.sin(a[2]) + dz * Math.cos(a[2]));
        if (Math.abs(Math.sin(a[2] - b[2])) < 0.05 && along < 1.5 && across < 0.4) near++;
      }));
    }
    expect(before).toBeGreaterThan(500); expect(after).toBeLessThan(before); expect(after / before).toBeGreaterThan(0.85); expect(near).toBe(0);
  });
});

describe('mobiliář v kolejišti', () => {
  const RECYCLING = FURN_KINDS.indexOf('recycling'), rail = (o: object = {}) => [{ id: 1, t: 'rail', p: Float32Array.from([-50, 0, 50, 0]), ...o }] as never;

  it('do průjezdu vlaku nezasahuje ani krajem, vedle něj a pod mostem zůstává', () => {
    const f = Float32Array.from([0, 1, BENCH, 0, 0, 2.1, RECYCLING, 0, 10, 2.3, RECYCLING, 0, 20, 3, RECYCLING, Math.PI / 2, 30, 3, BENCH, 0]);
    expect(xs(clearRailway(f, rail())!)).toEqual([10, 30]);
    for (const o of [{ bridge: 1 }, { tunnel: 1 }, { t: 'tram' }]) expect(clearRailway(f, rail(o))).toBe(f);
    expect(clearRailway(undefined, rail())).toBeUndefined();
  });

  it('ve skutečných datech zmizí jen pár kusů, mezi nimi kontejnery v kolejišti hlavního nádraží', () => {
    let gone = 0, station = 0;
    for (const name of readdirSync('public/data/world').filter((n) => /^t_.*\.bin$/.test(n))) {
      const t = decodeTile(readFileSync(`public/data/world/${name}`)), f = t.furn, out = clearRailway(f, t.rails);
      if (!f || !out) continue;
      gone += (f.length - out.length) / 4;
      const at = (a: Float32Array) => { for (let i = 0; i < a.length; i += 4) if (a[i + 2] === RECYCLING && Math.hypot(a[i] - 1087, a[i + 1] - 526) < 2) return 1; return 0; };
      station += at(f) - at(out);
    }
    expect(station).toBe(1); expect(gone).toBeLessThan(12);
  });
});
