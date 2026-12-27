// Pás trati leží na vozovce i tam, kde se vozovka nad hrubým terénem zvedá (nábřeží Edvarda Beneše, #1408).
import { preparedTest } from '../lib/preparedTest';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect } from 'vitest';
import { decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { KIND, terrainSurface } from '../../src/roads/roadGeometry';
import { RoadIndex } from '../../src/roads/workerRoads';
import { readRoads } from '../../tools/lib/road-files.mjs';

const DATA = 'public/data';
const terrain = decodeTerrain(readFileSync(`${DATA}/terrain.bin`));
const tileAt = (x: number, z: number) => {
  const file = `${DATA}/world/${tileFile(x, z)}`;
  return existsSync(file) ? decodeTile(readFileSync(file)) : null;
};

/** podíl bodů kolejnic ve vozovce dlaždice, které zakryje asfalt, a podíl těch nad terénem zvednutým o víc než 0,2 m; yield odděluje kroky přípravy */
function* railsUnderRoad(tx: number, tz: number) {
  const tile = tileAt(tx, tz)!, edge = [-1, 0, 1].flatMap((i) => [-1, 0, 1].flatMap((j) => (i || j ? tileAt(tx + i, tz + j)?.rails ?? [] : [])));
  const points: { x: number; z: number; rail: number; road: number }[] = [], cells = new Map<string, typeof points>();
  for (const r of tile.rails) if (r.t === 'tram' && !r.bridge && !r.tunnel) for (let k = 0; k + 3 < r.p.length; k += 2) {
    const dx = r.p[k + 2] - r.p[k], dz = r.p[k + 3] - r.p[k + 1], len = Math.hypot(dx, dz);
    for (let s = 0.5; s < len; s++) for (const u of [-0.72, 0.72]) {
      const p = { x: r.p[k] + (dx * s - dz * u) / len, z: r.p[k + 1] + (dz * s + dx * u) / len, rail: -Infinity, road: -Infinity };
      const key = `${Math.floor(p.x / 4)},${Math.floor(p.z / 4)}`;
      points.push(p);
      cells.set(key, [...cells.get(key) ?? [], p]);
    }
  }
  yield;
  const index = new RoadIndex(readRoads(`${DATA}/roads.bin`));
  yield;
  const geo = index.build(tile, terrain, undefined, edge);
  yield;
  for (const g of geo) if (g) for (let t = 0; t < g.index.length; t += 3) {
    const [a, b, c] = [g.index[t], g.index[t + 1], g.index[t + 2]], P = g.position, kind = (g.road[a * 4 + 3] >> 8) & 15;
    if (kind !== KIND.carriage && kind !== KIND.nonAsphalt && kind !== KIND.tram) continue;
    const xs = [P[a * 3], P[b * 3], P[c * 3]], zs = [P[a * 3 + 2], P[b * 3 + 2], P[c * 3 + 2]];
    const d = (xs[1] - xs[0]) * (zs[2] - zs[0]) - (xs[2] - xs[0]) * (zs[1] - zs[0]);
    if (Math.abs(d) < 1e-9) continue;
    for (let i = Math.floor(Math.min(...xs) / 4); i <= Math.max(...xs) / 4; i++) for (let j = Math.floor(Math.min(...zs) / 4); j <= Math.max(...zs) / 4; j++) {
      for (const p of cells.get(`${i},${j}`) ?? []) {
        const v = ((p.x - xs[0]) * (zs[2] - zs[0]) - (xs[2] - xs[0]) * (p.z - zs[0])) / d, w = ((xs[1] - xs[0]) * (p.z - zs[0]) - (p.x - xs[0]) * (zs[1] - zs[0])) / d;
        if (v < 0 || w < 0 || v + w > 1) continue;
        const y = P[a * 3 + 1] * (1 - v - w) + P[b * 3 + 1] * v + P[c * 3 + 1] * w;
        if (kind === KIND.tram) p.rail = Math.max(p.rail, y); else p.road = Math.max(p.road, y);
      }
    }
  }
  yield;
  const both = points.filter((p) => p.rail > -Infinity && p.road > -Infinity);
  return {
    points: both.length,
    // shader kreslí pás trati o 4,5 cm výš (RoadMeshes)
    hidden: both.filter((p) => p.rail + 0.045 < p.road).length / both.length,
    raised: both.filter((p) => p.road - terrainSurface(terrain, p.x, p.z) > 0.2).length / both.length,
  };
}

describe('koleje na vozovce', () => {
  preparedTest('na nábřeží Edvarda Beneše asfalt nezakryje kolejnice', 4, function* () {
    const { points, hidden, raised } = yield* railsUnderRoad(-1, -2);
    expect(points).toBeGreaterThan(1500);
    expect(raised).toBeGreaterThan(0.03); // jinak by test nic neověřil
    expect(hidden).toBeLessThan(0.01);
  });
});
