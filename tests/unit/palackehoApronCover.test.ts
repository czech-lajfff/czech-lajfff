// Ulice na severním předmostí Palackého mostu nesmí překreslit kolejnice mostu a ořez přitom nesmí změnit herní data.
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile, unpackTerrainSync, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import * as geometry from '../../src/roads/roadGeometry';
import { RoadIndex } from '../../src/roads/workerRoads';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { footingOf } from '../../src/world/footing';
import { raisedOf } from '../../src/world/raisedRoads';
import { onPalackehoApron, PALACKEHO_FRAME as f } from '../../src/world/palackehoLayout';
import { RiverMask } from '../../src/world/river';
import { joinRiver } from '../../src/world/riverPools.mjs';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { Terrain } from '../../src/world/Terrain';
import { readRoads } from '../../tools/lib/road-files.mjs';

const skip = vi.hoisted(() => ({ clip: false }));
vi.mock('../../src/roads/roadGeometry', async (load) => {
  const real = await load<typeof geometry>();
  return { ...real, clipDrawnUnderDeck: (...args: Parameters<typeof real.clipDrawnUnderDeck>) => { if (!skip.clip) real.clipDrawnUnderDeck(...args); } };
});

const read = (file: string) => readFileSync(`public/data/${file}`);
const rect = { minX: -1000, minZ: 1500, maxX: -500, maxZ: 2000 };
const surfaces = new Set<number>([geometry.KIND.carriage, geometry.KIND.nonAsphalt, geometry.KIND.sidewalk, geometry.KIND.curb,
  geometry.KIND.footway, geometry.KIND.pedestrian, geometry.KIND.mosaic]);

describe('předmostí Palackého mostu: ulice pod mostovkou', () => {
  let before: ReturnType<RoadIndex['build']>, after: ReturnType<RoadIndex['build']>;
  let collide: (geo: ReturnType<RoadIndex['build']>) => Collision;
  beforeAll(() => {
    const base = decodeBase(unpackWorldSync(read('world/base.bin')));
    const grid = decodeTerrain(unpackTerrainSync(read('terrain.bin')));
    fitStartTerrain(grid, base);
    levelStreetGround(grid);
    const json = (file: string) => JSON.parse(read(file).toString());
    const terrain = new Terrain(grid, base.bbox, new RiverMask(base.water, joinRiver(json('river.json'), json('river-levels.json')), base.bbox), 1);
    const bridges = new Bridges(base, terrain);
    const index = new RoadIndex(readRoads('public/data/roads.bin'));
    const tile = decodeTile(unpackWorldSync(read('world/t_-2_3.bin')));
    skip.clip = true;
    before = index.build(tile, grid);
    skip.clip = false;
    after = index.build(tile, grid);
    collide = (geo) => {
      const collision = new Collision(terrain, bridges, []);
      collision.setRaisedRoads('t', raisedOf(geo), rect);
      collision.setFooting('t', footingOf(geo));
      return collision;
    };
  }, 120_000);

  /** trojúhelníky povrchů ulic, jejichž střed leží uvnitř předmostí */
  const inside = (geo: ReturnType<RoadIndex['build']>) => {
    let n = 0;
    for (const g of geo) if (g) for (let i = 0; i < g.index.length; i += 3) {
      const ids = [g.index[i], g.index[i + 1], g.index[i + 2]];
      if (!surfaces.has(g.road[ids[0] * 4 + 3] >> 8)) continue;
      const x = ids.reduce((a, j) => a + g.position[j * 3], 0) / 3, z = ids.reduce((a, j) => a + g.position[j * 3 + 2], 0) / 3;
      const s = f.station(x, z), o = f.offset(x, z);
      if (onPalackehoApron(s - 0.1, o) && onPalackehoApron(s + 0.1, Math.abs(o) + 0.1)) n++;
    }
    return n;
  };

  it('na předmostí se nekreslí povrch ulice', () => {
    expect(inside(before)).toBeGreaterThan(0);
    expect(inside(after)).toBe(0);
  });

  it('výška chůze a nohou postav se nezmění nikde na předmostí ani kolem jeho krajů', () => {
    const a = collide(before), b = collide(after), changed: string[] = [];
    let raised = 0;
    for (let s = -10; s <= 3; s += 0.2) for (let o = -16; o <= 16; o += 0.2) {
      const { x, z } = f.at(s, o), y = a.groundAt(x, z).y;
      if (y > 10) raised++;
      if (Math.abs(b.groundAt(x, z).y - y) > 1e-6 || Math.abs(b.feetAt(x, z) - a.feetAt(x, z)) > 1e-6) changed.push(`${s.toFixed(1)};${o.toFixed(1)}`);
    }
    expect(raised).toBeGreaterThan(1000);
    expect(changed).toEqual([]);
    // místo, kde by bez povrchu ulice postava propadla k hladině
    expect(b.groundAt(-536.783982, 1599.807541).y).toBeGreaterThan(12);
  });
});
