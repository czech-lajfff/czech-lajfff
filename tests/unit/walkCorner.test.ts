import { describe, expect, it } from 'vitest';
import { buildRoadTile, coordKey, KIND } from '../../src/roads/roadGeometry';
import { walkCorners } from '../../src/roads/walkCorner';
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

describe('vidlice Pod Krejcárkem', () => {
  // body z dlaždice t_6_-2; oba směry se rozbíhají z (3502, −532) a úsek 1216459363 s tím uzlem nesousedí
  const roads = [
    { id: 4882863, p: new Float32Array([3502, -532, 3470, -524]), w: 6.9, flags: WAY.ONEWAY | WAY.SIDEWALK_L },
    { id: 1216459363, p: new Float32Array([3470, -524, 3455, -520, 3448, -518]), w: 10, flags: WAY.ONEWAY | WAY.SIDEWALK_L | WAY.SIDEWALK_R },
    { id: 1235259288, p: new Float32Array([3453, -507, 3476, -518, 3502, -532]), w: 10, flags: WAY.ONEWAY | WAY.SIDEWALK_L | WAY.SIDEWALK_R },
    { id: 566826592, p: new Float32Array([3441, -502, 3453, -507]), w: 6, flags: WAY.ONEWAY },
  ];
  it('u uzlu zůstává vynechaný kus za druhou vozovkou', () => {
    const recs = roads.map(({ flags, ...r }) => ({ ...r, t: 'secondary' }));
    const junctions = new Map([[coordKey(3502, -532), [{ id: 4882863 }, { id: 1235259288 }]]]);
    const corners = walkCorners(recs[0], -1, 3.45, 5.45, junctions, (id) => recs.filter((r) => r.id === id), []);
    // `trimmedWalk` bere první úsek, který místo pokrývá
    const first = corners.find((c) => 0.5 > c.from - 0.01 && 0.5 < c.to + 0.01)!;
    expect(first.beyond?.[0]).toBeCloseTo(0, 1);
    expect(first.beyond?.[1]).toBeGreaterThan(0.8);
  });
  it('chodníky neleží v asfaltu sousedního směru', () => {
    const node = (x: number, z: number, ...ids: number[]) => [coordKey(x, z), ids.map((id) => ({ id, w: 10 }))] as const;
    const g = buildRoadTile({
      rect: { minX: 3000, minZ: -1000, maxX: 4000, maxZ: 0 }, roads: roads.map(({ flags, ...r }) => ({ ...r, t: 'secondary' })),
      rails: [], crossings: [], stops: [], height: () => 0,
      junctions: new Map([node(3502, -532, 4882863, 1235259288), node(3470, -524, 4882863, 1216459363), node(3453, -507, 1235259288, 566826592)]),
      way: (id) => ({ cls: 'secondary', lanes: 1, w: roads.find((r) => r.id === id)!.w, flags: roads.find((r) => r.id === id)!.flags, surf: 0 }),
    });
    const inside = (r: (typeof roads)[number], x: number, z: number) => {
      let best = Infinity;
      for (let i = 2; i < r.p.length; i += 2) {
        const dx = r.p[i] - r.p[i - 2], dz = r.p[i + 1] - r.p[i - 1], t = Math.max(0, Math.min(1, ((x - r.p[i - 2]) * dx + (z - r.p[i - 1]) * dz) / (dx * dx + dz * dz)));
        best = Math.min(best, Math.hypot(x - r.p[i - 2] - dx * t, z - r.p[i - 1] - dz * t));
      }
      return r.w / 2 - best;
    };
    let deepest = 0;
    const walk: number[][][] = [];
    for (const mesh of g) {
      if (!mesh) continue;
      for (let i = 0; i < mesh.index.length; i += 3) {
        const v = [0, 1, 2].map((k) => mesh.index[i + k]);
        if (v.some((k) => Math.round(mesh.road[k * 4 + 3]) >> 8 !== KIND.sidewalk)) continue;
        const cx = v.reduce((a, k) => a + mesh.position[k * 3], 0) / 3, cz = v.reduce((a, k) => a + mesh.position[k * 3 + 2], 0) / 3;
        for (const r of roads) deepest = Math.max(deepest, inside(r, cx, cz));
        walk.push(v.map((k) => [mesh.position[k * 3], mesh.position[k * 3 + 2]]));
      }
    }
    expect(deepest).toBeLessThan(0.15);
    const paved = (x: number, z: number) => walk.some(([a, b, c]) => {
      const side = (p: number[], q: number[]) => (q[0] - p[0]) * (z - p[1]) - (q[1] - p[1]) * (x - p[0]);
      const s = [side(a, b), side(b, c), side(c, a)];
      return s.every((d) => d >= -1e-3) || s.every((d) => d <= 1e-3);
    });
    /** bod `u` m od osy úseku (a → b) v poměru `t`; kladné u = vpravo po směru */
    const beside = (ax: number, az: number, bx: number, bz: number, t: number, u: number): [number, number] => {
      const l = Math.hypot(bx - ax, bz - az);
      return [ax + (bx - ax) * t - (bz - az) / l * u, az + (bz - az) * t + (bx - ax) / l * u];
    };
    // vnější chodníky průchozího tahu zůstávají: jižní u východního směru, severní u západního
    expect(paved(...beside(3476, -518, 3502, -532, 0.5, 6))).toBe(true);
    expect(paved(...beside(3470, -524, 3455, -520, 0.5, 6))).toBe(true);
    // vnitřní klín mezi směry je jen asfalt
    expect(paved(...beside(3476, -518, 3502, -532, 0.05, -6))).toBe(false);
    expect(paved(...beside(3470, -524, 3455, -520, 0.2, -6))).toBe(false);
  });
});
