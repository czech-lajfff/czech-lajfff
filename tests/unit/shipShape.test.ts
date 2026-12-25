import { readdirSync, readFileSync } from 'node:fs';
import { ShapeUtils, Vector2 } from 'three';
import { describe, expect, it } from 'vitest';
import type { BuildingRec, TileData } from '../../src/data/types';
import { decodeBase, decodeLod, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import { RiverMask } from '../../src/world/river';
import { sampleHeight } from '../../src/world/heightfield';
import { deckCount, FREEBOARD, findGangway, isMooredShip, shipOutline, shipShape, shrink } from '../../src/world/shipShape';
import { readRiver } from '../../tools/lib/river-files.mjs';

const dir = 'public/data/world/', read = (f: string) => readFileSync('public/data/' + f);
const world = decodeBase(read('world/base.bin')), mask = new RiverMask(world.water, readRiver(), world.bbox), terrain = decodeTerrain(read('terrain.bin'));
const ships: BuildingRec[] = readdirSync(dir).filter((f) => f.startsWith('t_')).flatMap((f) => (decodeTile(readFileSync(dir + f)) as TileData).buildings.filter(isMooredShip));
const triangulate = (r: [number, number][]) => ShapeUtils.triangulateShape(r.map(([x, z]) => new Vector2(x, z)), []);
const build = (b: BuildingRec) => {
  const outline = shipOutline(b.p), level = mask.levels[mask.poolNear(outline[0][0], outline[0][1], 40)];
  return { level, shape: shipShape(b.id, outline, level, triangulate, findGangway(outline, (x, z) => mask.isWater(x, z), (x, z) => sampleHeight(terrain, x, z), level)) };
};

describe('zakotvené lodě místo domů', () => {
  it('žádná loď ani hausbót z dat se nekreslí jako dům, ani z dálky', () => {
    console.log(`lodí a hausbótů: ${ships.length}; s lávkou ${ships.filter((b) => findGangway(shipOutline(b.p), (x, z) => mask.isWater(x, z), (x, z) => sampleHeight(terrain, x, z), 0)).length}`);
    expect(ships.length).toBeGreaterThan(30);
    expect(ships.every(isHiddenBuilding)).toBe(true);
    const far = decodeLod(read('world/lod.bin')).tiles.flatMap((t) => t.buildings).filter(isMooredShip);
    expect(far.every(isHiddenBuilding)).toBe(true);
    expect(isHiddenBuilding({ id: 1, t: 'boathouse', p: [0, 0, 5, 0, 5, 5], h: 6 })).toBe(false);
  });
  it('žádná loď neleží na břehu pod terénem', () => {
    for (const b of ships) {
      const ring = shipOutline(b.p), level = mask.levels[mask.poolNear(ring[0][0], ring[0][1], 40)];
      const mid = [0, 1].map((k) => ring.reduce((s, p) => s + p[k], 0) / ring.length);
      expect(mask.isWater(mid[0], mid[1]), String(b.id)).toBe(true);
      for (const [x, z] of [...ring, mid]) expect(sampleHeight(terrain, x, z) - level, String(b.id)).toBeLessThan(FREEBOARD / 2);
    }
    // hausbót za obrysem řeky zůstává stavbou, kreslí se i koliduje
    const ashore = { id: 102685324, t: 'houseboat', p: [-904, 1132, -900, 1132, -900, 1140], h: 4.3 };
    expect(isMooredShip(ashore) || isHiddenBuilding(ashore)).toBe(false);
  });
  it('je nízká, sahá pod hladinu a drží se obrysu', () => {
    for (const b of ships) {
      const { level, shape } = build(b), ys = shape.position.filter((_, i) => i % 3 === 1);
      expect(shape.position.every(Number.isFinite), String(b.id)).toBe(true);
      expect(shape.decks, String(b.id)).toBeGreaterThan(0);
      expect(shape.height, String(b.id)).toBeLessThan(10.1);
      expect(Math.min(...ys), String(b.id)).toBeLessThan(level - 0.5);
      expect(shape.index.length / 3, String(b.id)).toBeLessThan(4000);
      expect(Math.max(...shape.index)).toBeLessThan(shape.position.length / 3);
    }
  });
  it('boky míří ven a paluba nahoru', () => {
    const { position: p, index } = shipShape(5, shipOutline([0, 0, 0, 8, 40, 8, 40, 0]), 0, triangulate, null);
    const normal = (t: number) => {
      const [a, b, c] = [0, 1, 2].map((k) => index[t * 3 + k] * 3), u = [0, 1, 2].map((k) => p[b + k] - p[a + k]), v = [0, 1, 2].map((k) => p[c + k] - p[a + k]);
      return { n: [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], x: (p[a] + p[b] + p[c]) / 3 - 20, z: (p[a + 2] + p[b + 2] + p[c + 2]) / 3 - 4 };
    };
    for (let t = 0; t < 16; t++) { const { n, x, z } = normal(t); expect(n[0] * x + n[2] * z).toBeGreaterThan(0); }
    for (const t of [16, 17]) expect(normal(t).n[1]).toBeGreaterThan(0);
  });
  it('počet palub plyne z délky a šířky, ne z výšky v datech', () => {
    expect(deckCount(shipOutline([0, 0, 0, 10, 60, 10, 60, 0]))).toBe(3);
    expect(deckCount(shipOutline([0, 0, 0, 6, 30, 6, 30, 0]))).toBe(2);
    expect(deckCount(shipOutline([0, 0, 0, 4, 12, 4, 12, 0]))).toBe(1);
    expect(shrink(shipOutline([0, 0, 0, 2, 12, 2, 12, 0]), 1.5)).toBeNull();
  });
});
