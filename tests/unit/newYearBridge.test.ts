import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { mulberry32 } from '../../src/core/util';
import { bridgeCrowd, company, type BridgeGroup } from '../../src/attractions/newYearCrowd';
import { CHARLES_STATUES } from '../../src/data/charlesBridge';
import { decodeBase } from '../../src/data/worldCodec.mjs';
import { toLocal } from '../../src/geo/proj';

/** tři sousední skupinky téže strany ve stejné vzdálenosti od osy a se stejným rozestupem */
function rows(groups: readonly BridgeGroup[]): number {
  let found = 0;
  for (const side of [-1, 1]) {
    const g = groups.filter((x) => Math.sign(x.off) === side).sort((a, b) => a.s - b.s);
    for (let i = 2; i < g.length; i++) {
      const [a, b, c] = [g[i - 2], g[i - 1], g[i]];
      if (Math.abs(b.s - a.s - (c.s - b.s)) < 0.15 && Math.max(a.off, b.off, c.off) - Math.min(a.off, b.off, c.off) < 0.25) found++;
    }
  }
  return found;
}

/** dřívější dvě řady (smyčka z NewYear.ts před touto změnou) na rovném úseku: kolik lidí postavily */
function oldCount(len: number, rnd: () => number): number {
  let n = 0;
  for (let side = 0; side < 2; side++) for (let s = rnd() * 2; s < len;) { const { members, reach } = company(rnd); rnd(); n += members.length; s += 2 * reach + 0.5 + rnd() * 1.4; }
  return n;
}

/** bod vůči ose: vzdálenost od začátku a od osy se znaménkem strany */
function project(pts: number[], x: number, z: number): { s: number; v: number } {
  let best = { s: 0, v: Infinity }, acc = 0;
  for (let i = 0; i < pts.length / 2 - 1; i++) {
    const ax = pts[i * 2], az = pts[i * 2 + 1], dx = pts[i * 2 + 2] - ax, dz = pts[i * 2 + 3] - az, len = Math.hypot(dx, dz);
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (len * len || 1))), d = Math.hypot(x - ax - dx * t, z - az - dz * t);
    if (d < Math.abs(best.v)) best = { s: acc + len * t, v: d * Math.sign((z - az) * dx - (x - ax) * dz) };
    acc += len;
  }
  return best;
}

function check(pts: number[], heights: number[], edge: number, seed: number): BridgeGroup[] {
  const groups = bridgeCrowd([{ name: 'Karlův most', pts, heights }], mulberry32(seed));
  const statues = CHARLES_STATUES.map((s) => toLocal(s.lat, s.lon));
  const people = groups.flatMap((g) => g.spots).map(([x, , z]) => {
    for (const [sx, sz] of statues) expect(Math.hypot(x - sx, z - sz)).toBeGreaterThanOrEqual(1.3);
    return project(pts, x, z);
  });
  for (const g of groups) { expect(g.spots.length).toBeGreaterThanOrEqual(2); expect(g.spots.length).toBeLessThanOrEqual(6); }
  for (const p of people) expect(Math.abs(p.v)).toBeLessThanOrEqual(edge - 0.25 + 1e-6);
  // v každém řezu mostem se dá projít: mezi lidmi (a k zábradlí) je aspoň 1,9 m
  const end = Math.max(...people.map((p) => p.s));
  for (let at = 0; at <= end; at += 0.5) {
    const v = [-edge, ...people.filter((p) => Math.abs(p.s - at) < 0.25).map((p) => p.v).sort((a, b) => a - b), edge];
    expect(Math.max(...v.slice(1).map((x, i) => x - v[i]))).toBeGreaterThanOrEqual(1.9);
  }
  expect(rows(groups)).toBe(0);
  // průchod není rovný pás podél osy: někdo stojí i uprostřed mostu
  expect(people.filter((p) => Math.abs(p.v) < 0.6).length / people.length).toBeGreaterThan(0.05);
  // u zábradlí jen menší část skupinek
  expect(groups.filter((g) => Math.abs(g.off) > edge - g.reach - 0.55).length / groups.length).toBeLessThan(0.45);
  return groups;
}

describe('skupinky na mostě o Silvestru', () => {
  it('na rovném mostě nejsou řady, lidí není víc než dřív a rozmístění se opakuje', () => {
    const pts = [0, 0, 250, 0, 500, 0], heights = [5, 7, 5];
    const groups = check(pts, heights, 3.7, 3112), n = groups.reduce((a, g) => a + g.spots.length, 0);
    const before = Array.from({ length: 20 }, (_, k) => oldCount(500, mulberry32(k + 1))).reduce((a, b) => a + b) / 20;
    expect(n).toBeLessThanOrEqual(before * 1.02);
    expect(n).toBeGreaterThan(before * 0.9);
    // po délce nerovnoměrně: nejplnější dvacetimetrový díl má výrazně víc lidí než nejprázdnější
    const bins = new Array<number>(25).fill(0);
    for (const g of groups) bins[Math.min(24, Math.floor(g.s / 20))] += g.spots.length;
    expect(Math.max(...bins) / Math.min(...bins)).toBeGreaterThan(1.7);
    expect(bridgeCrowd([{ name: 'Karlův most', pts, heights }], mulberry32(3112))).toEqual(groups);
  });

  it('za čelem mostovky nestojí nikdo', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const spots = bridgeCrowd([{ name: 'Karlův most', pts: [0, 0, 30, 0], heights: [5, 5] }], mulberry32(seed)).flatMap((g) => g.spots);
      expect(spots.length).toBeGreaterThan(0);
      for (const [x] of spots) { expect(x).toBeGreaterThan(0); expect(x).toBeLessThan(30); }
    }
  });

  it('na skutečném Karlově mostě stojí na mostovce mimo sochy', () => {
    const ways = decodeBase(readFileSync('public/data/world/base.bin')).bridges.filter((b) => b.name === 'Karlův most');
    const groups = ways.flatMap((w, k) => {
      const pts = Array.from(w.p);
      return check(pts, Array.from({ length: pts.length / 2 }, () => 10), 3.7, 3112 + k);
    });
    expect(groups.length).toBeGreaterThan(100);
  });
});
