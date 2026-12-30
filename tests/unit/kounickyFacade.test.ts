import { readFileSync } from 'node:fs';
import { Ray, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { decodeLod, decodeTile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry';
import { MODEL_PANE } from '../../src/world/shopRooms';

it('Kounický palác má sedm os, celé první patro nad portálem a dva vikýře v obou LOD', () => {
  const { buildings } = decodeTile(Uint8Array.from(readFileSync('public/data/world/t_-3_0.bin')).buffer);
  const base = 6.684, top = 26.582, eave = top - 4.4;
  const rec = { ...buildings.find(b => b.id === 60019)!, h: top - base, rise: 4.4 };
  const streetHeight = (x: number) => base + (x <= -1129 ? 1.5 : 1.25);
  const g = buildTileGeometry([{ rec, base, top, streetHeight }], () => false)!;
  expect(g.index.length / 3).toBeLessThanOrEqual(2000);
  const rows = new Map<number, Set<number>>();
  const second = new Map<number, number[]>();
  let balconyLow = Infinity;
  for (let i = 0; i < g.position.length / 3; i++) {
    const [col, row, type] = g.extra.subarray(4 * i, 4 * i + 3);
    if (type !== MODEL_PANE) continue;
    if (!rows.has(row)) rows.set(row, new Set());
    rows.get(row)!.add(col);
    if (col === 4 && row === -2) balconyLow = Math.min(balconyLow, g.position[3 * i + 1]);
    if (row === -3) {
      if (!second.has(col)) second.set(col, []);
      second.get(col)!.push(g.position[3 * i + 1]);
    }
    if (col !== 4) {
      const start = col < 4 ? 32 : 14;
      const [x0, z0, x1, z1] = rec.p.subarray(start, start + 4);
      const [x, , z] = g.position.subarray(3 * i, 3 * i + 3);
      const offset = ((x - x0) * (z1 - z0) - (z - z0) * (x1 - x0)) / Math.hypot(x1 - x0, z1 - z0);
      expect(offset).toBeGreaterThan(0.048);
      expect(offset).toBeLessThan(0.12);
    }
  }
  expect([...rows.get(-1)!].sort()).toEqual([1, 2, 3, 5, 6, 7]);
  expect([...rows.get(-2)!].sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
  expect([...rows.get(-3)!].sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
  expect(balconyLow).toBeGreaterThan(streetHeight(-1133) + 4.7);
  const reference = second.get(4)!;
  for (const heights of second.values()) {
    expect(Math.min(...heights)).toBe(Math.min(...reference));
    expect(Math.max(...heights)).toBe(Math.max(...reference));
  }

  const lod = decodeLod(readFileSync('public/data/world/lod.bin')).tiles.find(t => t.tx === -3 && t.tz === 0)!;
  const b = lod.buildings.find(b => b.id === rec.id)!;
  const distant = buildLodGeometry([{ b: { ...b, h: top - base }, base, tx: -3, tz: 0 }])!;
  // Tmavá okna vikýřů jsou nad okapem pouze ve dvou samostatných skupinách.
  for (const mesh of [g, distant]) {
    const dormers = new Set<number>();
    for (let i = 0; i < mesh.position.length / 3; i++) {
      const [x, y, z] = mesh.position.subarray(3 * i, 3 * i + 3);
      if (y <= eave + 1.05 || y >= eave + 2.5 || z > 18 || mesh.normal[3 * i + 2] > -0.8) continue;
      const [r, g, b] = mesh.color.subarray(3 * i, 3 * i + 3);
      if (r < g && g < b) dormers.add(x < -1134 ? -1 : 1);
    }
    expect([...dormers].sort()).toEqual([-1, 1]);
    const ends = [new Vector3(rec.p[14], eave, rec.p[15]), new Vector3(rec.p[34], eave, rec.p[35])];
    const along = ends[0].clone().sub(ends[1]).normalize(), outward = new Vector3(-along.z, 0, along.x);
    const a = new Vector3(), b = new Vector3(), c = new Vector3(), hit = new Vector3();
    for (const [i, end] of ends.entries()) {
      // Jediný zásah ve vysazeném profilu i na obou stranách styku s atikou.
      for (const [depth, height] of [[0.34, 0], [-0.08, 0.13], [-0.38, 0.13], [-0.08, 0.42]]) {
        const direction = along.clone().multiplyScalar(i ? 1 : -1);
        const origin = end.clone().addScaledVector(outward, depth).addScaledVector(direction, -0.10);
        origin.y += height;
        const ray = new Ray(origin, direction);
        let hits = 0;
        for (let j = 0; j < mesh.index.length; j += 3) {
          a.fromArray(mesh.position, 3 * mesh.index[j]);
          b.fromArray(mesh.position, 3 * mesh.index[j + 1]);
          c.fromArray(mesh.position, 3 * mesh.index[j + 2]);
          if (ray.intersectTriangle(a, b, c, true, hit) && Math.abs(origin.distanceTo(hit) - 0.10) < 0.001) hits++;
        }
        expect(hits).toBe(1);
      }
    }
  }
});
