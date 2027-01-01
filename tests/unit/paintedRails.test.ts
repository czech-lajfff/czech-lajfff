import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import painted from '../../src/data/paintedRails.json';
import { buildRoadGround, KIND, type RoadTileInput } from '../../src/roads/roadGeometry';
import { decodeTile, unpackWorldSync } from '../../src/data/worldCodec.mjs';

it('za severním koncem Negrelliho leží koleje ve štěrku až k dalšímu mostu', () => {
  const tile = decodeTile(unpackWorldSync(readFileSync('public/data/world/t_2_-3.bin')));
  const rails = tile.rails.filter((r) => painted.ids.includes(r.id));
  expect(rails.map((r) => r.id).sort()).toEqual([...painted.ids].sort());
  expect(rails.every((r) => !r.bridge && !r.tunnel)).toBe(true);
  const geo = buildRoadGround({ rect: { minX: 1000, minZ: -1500, maxX: 1500, maxZ: -1000 }, roads: [], rails, way: () => undefined,
    junctions: new Map(), crossings: [], stops: [], height: () => 0 } as unknown as RoadTileInput).filter((g) => !!g);
  const covered = (x: number, z: number) => geo.some((g) => {
    for (let i = 0; i < g.index.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => g.index[i + k]);
      if (g.road[4 * a + 3] >> 8 !== KIND.tram) continue;
      const side = (p: number, q: number) => (g.position[3 * q] - g.position[3 * p]) * (z - g.position[3 * p + 2]) - (g.position[3 * q + 2] - g.position[3 * p + 2]) * (x - g.position[3 * p]);
      const u = side(a, b), v = side(b, c), w = side(c, a);
      if ((u >= 0 && v >= 0 && w >= 0) || (u <= 0 && v <= 0 && w <= 0)) return true;
    }
    return false;
  });
  for (const r of rails) for (let i = 0; i + 3 < r.p.length; i += 2) expect(covered((r.p[i] + r.p[i + 2]) / 2, (r.p[i + 1] + r.p[i + 3]) / 2), `${r.id}`).toBe(true);
});
