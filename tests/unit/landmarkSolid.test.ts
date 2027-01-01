import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { createLandmarks } from '../../src/world/Landmarks';
import { TOWERS } from '../../src/world/landmarkRules';
import { sampleHeight } from '../../src/world/heightfield';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';

const data = (file: string) => readFileSync('public/data/' + file);
const base = decodeBase(data('world/base.bin')), dmr = decodeTerrain(data('terrain.bin'));
const terrain = new Terrain(dmr, base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
const bridges = new Bridges(base, terrain);

function world(key: string) {
  const site = TOWERS.find((t) => t.key === key)!, [x, z] = site.c;
  const collision = new Collision(terrain, bridges);
  const tx = Math.floor(x / 500), tz = Math.floor(z / 500), tile = decodeTile(data(`world/t_${tx}_${tz}.bin`));
  const infos = tile.buildings.map((rec) => {
    let y = Infinity;
    for (let i = 0; i < rec.p.length; i += 2) y = Math.min(y, sampleHeight(dmr, rec.p[i], rec.p[i + 1]));
    return { rec, base: y + (rec.minH ?? 0), top: y + rec.h };
  });
  collision.addTile(`${tx},${tz}`, infos, tile.roads);
  const buildings = { infosNear: (px: number, pz: number, r: number) => infos.filter((i) => Math.abs(i.rec.p[0] - px) <= r && Math.abs(i.rec.p[1] - pz) <= r) };
  createLandmarks(new THREE.Scene(), collision, buildings as never, bridges, false)
    .placePending({ isAreaLoaded: (px: number, pz: number) => px === x && pz === z, tilesNear: () => [] } as never, true);
  return collision;
}

/** pěšky po 0,5 m dál než 80 m od startu */
function walksAway(collision: Collision, x0: number, z0: number): boolean {
  const seen = new Set(['0,0']), todo = [[0, 0, collision.groundAt(x0, z0).y]];
  for (let h = 0; h < todo.length; h++) {
    const [i, j, y] = todo[h];
    if (Math.hypot(i, j) > 160) return true;
    for (const [u, v] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
      if (seen.has(`${u},${v}`)) continue;
      const px = x0 + u / 2, pz = z0 + v / 2, g = collision.groundAt(px, pz, y);
      if (g.water || Math.abs(g.y - y) > 0.6 || collision.inside(px, pz, g.y + 0.5) || collision.resolve(px, pz, 0.35, g.y).hit) continue;
      seen.add(`${u},${v}`);
      todo.push([u, v, g.y]);
    }
  }
  return false;
}

describe('volné místo u nahrazených památek (#1620)', () => {
  // body z katalogu míst a z dat OSM uvnitř modelu: dřív je freeSpot vrátil beze změny a nedalo se z nich odejít
  for (const [key, x, z] of [['rudolfinum', -423.7, -275.9], ['wenceslas', 602.6, 858.7]] as const) {
    it(`${key}: vnitřek modelu není volné místo`, () => {
      const collision = world(key);
      const y = collision.groundAt(x, z).y;
      expect(collision.inside(x, z, y + 0.5)).toBe(true);
      const free = collision.freeSpot(x, z, 0.4, 80)!;
      expect(free).not.toBeNull();
      expect(collision.inside(free.x, free.z, collision.groundAt(free.x, free.z).y + 0.5)).toBe(false);
      expect(Math.hypot(free.x - x, free.z - z)).toBeGreaterThan(0.5);
    });
  }

  // Strahov: bod Fotopasu padá do rajského dvora a kout u křídla je stejně uzavřený
  for (const [x, z] of [[-2275.8, 157.9], [-2269.8, 163.9], [-2324.7, 133.7]] as const) {
    it(`Strahov ${x}, ${z}: z nabídnutého místa se dá odejít`, () => {
      const collision = world('strahovMonastery');
      const free = collision.freeSpot(x, z, 0.4, 120)!;
      expect(free).not.toBeNull();
      expect(walksAway(collision, free.x, free.z)).toBe(true);
    });
  }
});
