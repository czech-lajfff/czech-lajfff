import { describe, expect, it } from 'vitest';
import { buildRoadTile, coordKey, KIND } from '../../src/roads/roadGeometry';
import { WAY } from '../../src/data/roadCodec.mjs';

/** hlavní ulice z západu na východ a druhá, která z ní v (200, 200) vybíhá pod daným úhlem */
const tile = (degrees: number) => {
  const a = degrees * Math.PI / 180;
  const roads = [
    { id: 1, p: new Float32Array([100, 200, 200, 200, 300, 200]), w: 7, t: 'residential' },
    { id: 2, p: new Float32Array([200, 200, 200 + 80 * Math.cos(a), 200 + 80 * Math.sin(a)]), w: 6, t: 'residential' },
  ];
  const g = buildRoadTile({
    rect: { minX: 0, minZ: 0, maxX: 500, maxZ: 500 }, roads, rails: [], crossings: [], stops: [], height: () => 0,
    junctions: new Map([[coordKey(200, 200), [{ id: 1, w: 7 }, { id: 2, w: 6 }]]]),
    way: (id) => ({ cls: 'residential', lanes: 2, w: id === 1 ? 7 : 6, flags: WAY.SIDEWALK_L | WAY.SIDEWALK_R, surf: 0 }),
  })[0]!;
  const toAxis = (r: (typeof roads)[number], x: number, z: number) => {
    let best = Infinity;
    for (let i = 2; i < r.p.length; i += 2) {
      const dx = r.p[i] - r.p[i - 2], dz = r.p[i + 1] - r.p[i - 1];
      const t = Math.max(0, Math.min(1, ((x - r.p[i - 2]) * dx + (z - r.p[i - 1]) * dz) / (dx * dx + dz * dz)));
      best = Math.min(best, Math.hypot(x - r.p[i - 2] - dx * t, z - r.p[i - 1] - dz * t));
    }
    return best;
  };
  let walk = 0, deepest = 0;
  for (let i = 0; i < g.index.length; i += 3) {
    const v = [0, 1, 2].map((k) => g.index[i + k]);
    if (v.some((k) => Math.round(g.road[k * 4 + 3]) >> 8 !== KIND.sidewalk)) continue;
    const [p, q, r] = v.map((k) => [g.position[k * 3], g.position[k * 3 + 2]]);
    // CCW při pohledu shora (z na jih), tedy viditelná strana nahoře
    const area = ((q[1] - p[1]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[1] - p[1])) / 2;
    expect(area).toBeGreaterThan(-1e-3);
    walk += area;
    for (let m = 0; m <= 6; m++) for (let n = 0; m + n <= 6; n++) {
      const s = m / 6, t = n / 6, x = p[0] + (q[0] - p[0]) * s + (r[0] - p[0]) * t, z = p[1] + (q[1] - p[1]) * s + (r[1] - p[1]) * t;
      for (const road of roads) deepest = Math.max(deepest, road.w / 2 - toAxis(road, x, z));
    }
  }
  return { walk, deepest, triangles: g.index.length / 3 };
};

describe('chodník v rohu křižovatky', () => {
  it.each([25, 40, 48, 65, 115, 132, 150])('pod úhlem %i° nevybíhá do vozovky druhé ulice', (degrees) => {
    const { walk, deepest } = tile(degrees);
    expect(deepest).toBeLessThan(0.06);
    expect(walk).toBeGreaterThan(500);
  });
  it('kolmý roh kreslí dál jen souvislý pás', () => {
    expect(tile(90).deepest).toBeLessThan(0.01);
    expect(tile(48).triangles - tile(90).triangles).toBeLessThan(40);
  });
});
