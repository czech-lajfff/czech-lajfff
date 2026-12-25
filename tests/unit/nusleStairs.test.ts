import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { buildRoadTile, terrainSurface } from '../../src/roads/roadGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import {
  buildNusleStairs, NUSLE_STAIR_AXIS, NUSLE_STAIR_LENGTH, NUSLE_STAIR_WAY,
  nusleFloorAt, nusleHalfWidth, nuslePoint, nusleTileSpan,
} from '../../src/world/nusleStairs';

const data = (name: string) => readFileSync(new URL('../../public/data/' + name, import.meta.url));
const terrain = decodeTerrain(data('terrain.bin'));
const height = (x: number, z: number) => sampleHeight(terrain, x, z);
const renderedGround = (x: number, z: number) => terrainSurface(terrain, x, z);
const profile = buildNusleStairs(height);

describe('Nuselské schody', () => {
  it('staví 181 stoupajících stupňů ve 14 ramenech s rovnými podestami', () => {
    const { surfaces } = profile;
    expect(surfaces.filter(s => s.kind === 'tread')).toHaveLength(181);
    expect(surfaces.filter(s => s.kind === 'landing')).toHaveLength(14); // 13 mezi rameny a horní nástup
    for (const [i, s] of surfaces.entries()) {
      if (s.kind !== 'approach') expect(s.low).toBe(s.high);
      if (i) {
        expect(s.start).toBeCloseTo(surfaces[i - 1].end, 9);
        expect(s.low).toBeGreaterThanOrEqual(surfaces[i - 1].high - 1e-8);
        expect(s.low - surfaces[i - 1].high).toBeLessThan(.25);
        if (s.kind === 'tread') expect(s.low).toBeGreaterThan(surfaces[i - 1].high);
      }
    }
  });

  it('připojí se k terénu na obou koncích a po celé šířce kryje zobrazený reliéf', () => {
    for (const at of [0, NUSLE_STAIR_LENGTH]) {
      const point = nuslePoint(at);
      expect(nusleFloorAt(profile, ...point)).toBeCloseTo(height(...point) + .035, 8);
    }
    for (const s of profile.surfaces) for (const t of [.01, .5, .99]) {
      const along = s.start + (s.end - s.start) * t;
      const y = s.low + (s.high - s.low) * t;
      for (const edge of [-1, 0, 1]) {
        const point = nuslePoint(along, edge * nusleHalfWidth(along));
        expect(nusleFloorAt(profile, ...point)).toBeCloseTo(y, 7);
        expect(y - renderedGround(...point)).toBeGreaterThan(-.025);
      }
      expect(nusleFloorAt(profile, ...nuslePoint(along, nusleHalfWidth(along) + .1))).toBeUndefined();
    }
  });

  it('naváže obě dlaždice bez mezery a využije stejné dávky s přírůstkem nejvýš 1 200 tris', () => {
    let extra = 0;
    const spans = [];
    for (const tz of [4, 3]) {
      const tile = decodeTile(data('world/t_2_' + tz + '.bin'));
      const r = tile.roads.find(r => r.id === NUSLE_STAIR_WAY && r.t === 'steps')!;
      spans.push(nusleTileSpan(r.p)!);
      const input = {
        rect: { minX: 1000, maxX: 1500, minZ: tz * 500, maxZ: (tz + 1) * 500 },
        roads: [r], rails: [], way: () => undefined, junctions: new Map(), crossings: [], stops: [],
        height: renderedGround, grid: terrain, platforms: [],
      };
      const count = (meshes: ReturnType<typeof buildRoadTile>) => meshes.map(g => (g?.index.length ?? 0) / 3);
      const before = count(buildRoadTile({ ...input, roads: [{ ...r, id: -1 }] }));
      const after = count(buildRoadTile(input));
      expect(after.map(Boolean)).toEqual(before.map(Boolean));
      extra += after.reduce((sum, n, i) => sum + n - before[i], 0);
    }
    expect(spans[0][0]).toBe(0);
    expect(spans[0][1]).toBe(spans[1][0]);
    const higher = nuslePoint(spans[1][0] + 1);
    expect(nusleFloorAt(profile, ...higher, [spans[0]])).toBeUndefined();
    expect(nusleFloorAt(profile, ...higher, spans)).toBeDefined();
    expect(spans[1][1]).toBeCloseTo(NUSLE_STAIR_LENGTH, 4);
    expect(nuslePoint(0)).toEqual(NUSLE_STAIR_AXIS[0]);
    expect(extra).toBeGreaterThan(0);
    expect(extra).toBeLessThanOrEqual(1200);
  });
});
