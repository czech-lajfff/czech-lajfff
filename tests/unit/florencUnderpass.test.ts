import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeBase, decodeLod, decodeTile } from '../../src/data/worldCodec.mjs';
import { isHiddenBuilding } from '../../src/world/landmarkRules';

const read = (file: string) => new Uint8Array(readFileSync(`public/data/${file}`)).buffer;
const IDS = [531416365, 531416368, 531416370];
const BRIDGES = [25921456, 121243388];

function nearest(p: ArrayLike<number>, x: number, z: number) {
  let best = Infinity;
  for (let i = 0; i + 3 < p.length; i += 2) {
    const ax = p[i], az = p[i + 1], dx = p[i + 2] - ax, dz = p[i + 3] - az, l2 = dx * dx + dz * dz || 1;
    let t = ((x - ax) * dx + (z - az) * dz) / l2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    best = Math.min(best, Math.hypot(x - (ax + dx * t), z - (az + dz * t)));
  }
  return best;
}

it('stavby pod magistrálou na Florenci nestojí přes vozovku na mostě', () => {
  const tile = decodeTile(read('world/t_2_-1.bin'));
  const lod = decodeLod(read('world/lod.bin')).tiles.find((t) => t.tx === 2 && t.tz === -1)!;
  const bridges = decodeBase(read('world/base.bin')).bridges.filter((b) => BRIDGES.includes(b.id));
  expect(bridges).toHaveLength(2);

  for (const id of IDS) {
    const house = tile.buildings.find((b) => b.id === id)!;
    expect(house, String(id)).toBeTruthy();
    expect(isHiddenBuilding(house), String(id)).toBe(true);
    expect(isHiddenBuilding({ ...house, p: [0, 0, 1, 0, 1, 1] }), `vzdálené id ${id}`).toBe(false);
    const far = lod.buildings.find((b) => b.id === id);
    expect(far && isHiddenBuilding(far), `LOD ${id}`).toBe(true);
  }

  for (const id of [479035981, 33295734]) {
    const neighbour = tile.buildings.find((b) => b.id === id)!;
    expect(neighbour, String(id)).toBeTruthy();
    expect(isHiddenBuilding(neighbour), `soused ${id}`).toBe(false);
  }

  for (const b of tile.buildings) {
    if (isHiddenBuilding(b)) continue;
    let minD = Infinity;
    for (let i = 0; i < b.p.length; i += 2) for (const br of bridges) minD = Math.min(minD, nearest(br.p, b.p[i], b.p[i + 1]));
    expect(minD, `dům ${b.id} přes vozovku`).toBeGreaterThan(6);
  }
});
