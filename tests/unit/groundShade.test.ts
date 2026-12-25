import { describe, expect, it } from 'vitest';
import { openSky, sunlitShare, writeAlpha } from '../../src/world/groundShade';

/** plán n × n px (1 px = 1 m): domy = obdélníky [x0, z0, x1, z1] */
function mask(n: number, houses: number[][]): Uint8Array {
  const m = new Uint8Array(n * n * 4);
  for (const [x0, z0, x1, z1] of houses) for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) m[(z * n + x) * 4] = 255;
  return m;
}
const N = 160;

describe('zastínění země zástavbou', () => {
  it('volná plocha je bez zastínění, u paty domu asi polovina oblohy', () => {
    const o = openSky(mask(N, [[0, 0, 60, N]]), N, 1);
    expect(o[80 * N + 120]).toBeCloseTo(1, 5);
    expect(o[80 * N + 60]).toBeGreaterThan(0.4);
    expect(o[80 * N + 60]).toBeLessThan(0.6);
    // od domu plynule přibývá
    for (let x = 60; x < 120; x++) expect(o[80 * N + x + 1]).toBeGreaterThanOrEqual(o[80 * N + x] - 1e-6);
  });
  it('úzká ulice je tmavší než široká a uzavřený dvůr tmavší než průběžná ulice', () => {
    const street = (w: number) => openSky(mask(N, [[0, 0, 80 - w / 2, N], [80 + w / 2, 0, N, N]]), N, 1)[80 * N + 80];
    expect(street(8)).toBeLessThan(street(16));
    expect(street(20)).toBeGreaterThan(0.45);
    expect(street(20)).toBeLessThan(0.65);
    expect(street(60)).toBeGreaterThan(0.95);
    const yard = openSky(mask(N, [[0, 0, N, 74], [0, 86, N, N], [0, 74, 74, 86], [86, 74, N, 86]]), N, 1)[80 * N + 80];
    expect(yard).toBeLessThan(street(12));
  });
  it('osluněný podíl ulice odpovídá délce stínu: v létě polovina, v zimě skoro nic, volná plocha vždy celá', () => {
    const sin = (deg: number) => Math.sin((deg * Math.PI) / 180);
    expect(sunlitShare(0.5, sin(63.4))).toBeCloseTo(0.5, 1);
    expect(sunlitShare(0.5, sin(16.5))).toBeLessThan(0.05);
    expect(sunlitShare(0, sin(5))).toBe(1);
  });
  it('okraj textury nevytváří stín ani světlo navíc', () => {
    const free = openSky(mask(N, []), N, 1), full = openSky(mask(N, [[0, 0, N, N]]), N, 1);
    for (const i of [0, N - 1, N * N - 1]) { expect(free[i]).toBeCloseTo(1, 5); expect(full[i]).toBeCloseTo(0, 4); }
  });
  it('zápis do alfy zachová barvy a plynule zvětší mřížku', () => {
    const rgba = new Uint8ClampedArray(8 * 8 * 4).fill(77), open = new Float32Array(16);
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) open[y * 4 + x] = x / 3;
    writeAlpha(rgba, 8, open, 4);
    const a = Array.from({ length: 8 }, (_, x) => rgba[(3 * 8 + x) * 4 + 3]);
    expect(a[0]).toBe(0);
    expect(a[7]).toBe(255);
    for (let x = 1; x < 8; x++) expect(a[x]).toBeGreaterThanOrEqual(a[x - 1]);
    expect(rgba[0]).toBe(77);
  });
});
