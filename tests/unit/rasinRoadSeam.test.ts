import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { curveTracks } from '../../src/roads/trackCurve';
import { RoadIndex } from '../../src/roads/workerRoads';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { readRoads } from '../../tools/lib/road-files.mjs';

// Skutečná data se načtou a pásy postaví mimo časovou mez testu.
const read = (file: string) => readFileSync('public/data/' + file);
const terrain = decodeTerrain(read('terrain.bin'));
fitStartTerrain(terrain, decodeBase(read('world/base.bin')));
levelStreetGround(terrain);
const tile = decodeTile(read('world/t_-2_3.bin'));
tile.rails = curveTracks(tile.rails);
const roads = new RoadIndex(readRoads()).build(tile, terrain);

it('spojuje oba pásy vozovky po hraně u přechodu na Rašínově nábřeží', () => {

  // Společná hrana v půdorysu. Terén ji rozděluje u z = 1660,57 a 1664,56.
  const ax = -519.211792, az = 1657.573975, bx = -518.747925, bz = 1666.677856;
  const dx = bx - ax, dz = bz - az, length = Math.hypot(dx, dz);
  const uses = new Map<string, number>();
  const onEdge = (x: number, z: number) => {
    const along = ((x - ax) * dx + (z - az) * dz) / length;
    return along >= -0.001 && along <= length + 0.001 && Math.abs((x - ax) * dz - (z - az) * dx) < length * 0.001;
  };
  for (const mesh of roads) if (mesh) {
    const { position: p, index } = mesh;
    for (let t = 0; t < index.length; t += 3) {
      for (let i = 0; i < 3; i++) {
        const a = index[t + i] * 3, b = index[t + (i + 1) % 3] * 3;
        if (p[a] === p[b] && p[a + 2] === p[b + 2]) continue;
        if (!onEdge(p[a], p[a + 2]) || !onEdge(p[b], p[b + 2])) continue;
        const point = (v: number) => p.subarray(v, v + 3).join(',');
        const key = [point(a), point(b)].sort().join(':');
        uses.set(key, (uses.get(key) ?? 0) + 1);
      }
    }
  }
  expect([...uses.values()]).toEqual([2, 2, 2]);
});
