import { readFileSync } from 'node:fs';
import { Ray, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { ARCADE_WALL, buildTileGeometry } from '../../src/world/buildingGeometry';
import { SHOP_PACK_MIN } from '../../src/world/shopFrontPlan';

it('portál Saského domu drží výšku obrysu a nemá zborcené trojúhelníky', () => {
  const tile = decodeTile(readFileSync('public/data/world/t_-3_0.bin'));
  const rec = tile.buildings.find(b => b.id === 518346574)!;
  const g = buildTileGeometry([{ rec, base: 0, top: rec.h }], () => false)!;
  console.log('Saský dům 518346574', g.index.length / 3);
  expect(g.index.length / 3).toBeLessThan(2000);
  // Původní hranol měl jen patu a střechu. Portál má nad vraty oblouk.
  const heights = new Set(g.position.filter((y, i) => i % 3 === 1 && y > 2.4 && y < 3.4));
  expect(heights.size).toBeGreaterThanOrEqual(5);
  expect(Math.max(...g.position.filter((_, i) => i % 3 === 1))).toBeCloseTo(rec.h, 3);
  for (let i = 0; i < g.index.length; i += 3) {
    const [a, b, c] = Array.from(g.index.slice(i, i + 3), k => 3 * k);
    const origin = new Vector3().fromArray(g.position, a);
    const u = new Vector3().fromArray(g.position, b).sub(origin);
    const v = new Vector3().fromArray(g.position, c).sub(origin);
    expect(u.cross(v).dot(new Vector3().fromArray(g.normal, a))).toBeGreaterThan(0);
  }
});

it.each([-1, 1])('boční paprsky zasáhnou návrat soklu i pásů k fasádě, strana %i', side => {
  const tile = decodeTile(readFileSync('public/data/world/t_-3_0.bin'));
  const rec = tile.buildings.find(b => b.id === 518346574)!;
  const g = buildTileGeometry([{ rec, base: 0, top: rec.h }], () => false)!;
  const along = new Vector3(-4.8, 0, -0.6).normalize().multiplyScalar(side);
  const front = new Vector3(0.6, 0, -4.8).normalize();
  const vertex = (i: number) => new Vector3().fromArray(g.position, g.index[i] * 3);
  for (const [row, edge] of [[300, 410], [267, 411], [327, 411], [66, 409]]) {
    for (const depth of [0.02, 0.25, 0.47]) {
      const centre = new Vector3(-1061.7, (345 - row) * 4.3 / 327, 32.5).addScaledVector(front, depth);
      const ray = new Ray(centre.clone().addScaledVector(along, 3), along.clone().negate());
      let hit = -Infinity;
      for (let i = 0; i < g.index.length; i += 3) {
        const p = ray.intersectTriangle(vertex(i), vertex(i + 1), vertex(i + 2), true, new Vector3());
        if (p) hit = Math.max(hit, p.sub(centre).dot(along));
      }
      expect(hit).toBeCloseTo((edge - 260) * Math.hypot(2.4, 0.3) / 165, 3);
    }
  }
});

it('za korunou Saského portálu zůstane plná fasáda mezi výlohou a vyšším patrem', () => {
  const tile = decodeTile(readFileSync('public/data/world/t_-3_0.bin'));
  const rec = tile.buildings.find(b => b.id === 518346584)!;
  const base = 5.183, top = 26.814, cap = 6.698 + 4.3;
  const g = buildTileGeometry([{
    rec, base, top, streetHeight: x => base + (x < -1050 ? 1.5 : 1.25), shopEdges: new Set([6, 7]),
    shopPoints: new Map([[6, [1]], [7, [3, 10, 15]]]),
  }], () => false)!;
  const wall: { u: number; y: number; width: number }[] = [];
  for (let i = 0; i < g.position.length / 3; i++) {
    if (Math.abs(g.normal[3 * i] - 0.108) > 0.002 || g.normal[3 * i + 1] !== 0) continue;
    wall.push({ u: g.extra[4 * i], y: g.position[3 * i + 1], width: g.extra[4 * i + 2] });
  }
  const panel = wall.filter(v => v.width === Math.fround(ARCADE_WALL));
  expect(panel).toHaveLength(4);
  expect(Math.min(...panel.map(v => v.u))).toBeCloseTo(22.84, 1);
  expect(Math.max(...panel.map(v => v.u))).toBeCloseTo(24.68, 1);
  const low = Math.min(...panel.map(v => v.y)), high = Math.max(...panel.map(v => v.y));
  expect(low).toBeGreaterThan(base + 1.5 + 3.46);
  expect(low).toBeLessThan(cap);
  expect(high).toBeGreaterThan(cap);
  expect(wall.filter(v => v.y < low || v.y > high).every(v => v.width >= SHOP_PACK_MIN)).toBe(true);
});
