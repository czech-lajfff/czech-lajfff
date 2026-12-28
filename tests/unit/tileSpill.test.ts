import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { pointInRing } from '../../src/core/util';
import { sampleHeight, WaterMask } from '../../src/world/heightfield';
import { groundWaterSampler } from '../../src/world/groundWater';
import { plantTile, treesAshore } from '../../src/world/planting';
import { treeInUjezdCut } from '../../src/world/ujezdCut';
import { addLawns, addLawnTrees } from '../../src/world/lawns';
import { markWooded } from '../../src/world/woodland';
import { curveTracks } from '../../src/roads/trackCurve';
import { SPILL_TILES } from '../../src/world/tileSpill';
import { readRiver } from '../../tools/lib/river-files.mjs';

const manifest = JSON.parse(readFileSync('public/data/world/index.json', 'utf8')) as { bbox: ConstructorParameters<typeof WaterMask>[0]; tileSize: number; list: [number, number][] };
const size = manifest.tileSize;
const tile = (tx: number, tz: number) => decodeTile(readFileSync(`public/data/world/t_${tx}_${tz}.bin`));
const terrain = decodeTerrain(readFileSync('public/data/terrain.bin')), base = decodeBase(readFileSync('public/data/world/base.bin'));
const height = (x: number, z: number) => sampleHeight(terrain, x, z);
const water = new WaterMask(manifest.bbox, 4, base.water), ground = groundWaterSampler(base.water, terrain, manifest.bbox, readRiver(), height);

/** náhodné stromy dlaždice tak, jak je dosadí worker (bez plotů a zahrad) */
function randomTrees(tx: number, tz: number): [number, number][] {
  const t = tile(tx, tz), noTree = (x: number, z: number) => ground.sunk(x, z) || treeInUjezdCut(x, z);
  treesAshore(t, size, noTree);
  t.rails = curveTracks(t.rails);
  addLawns(t.areas, tx * size, tz * size, size);
  addLawnTrees(t, tx * size, tz * size, size);
  markWooded(t.areas, height);
  const trees = plantTile(t, size, height, (x, z) => water.isWater(x, z), noTree)!;
  const cleared = new Set(trees.clearings ?? []), out: [number, number][] = [];
  for (let i = trees.fixed; i < trees.count; i++) {
    if (!cleared.has(i - trees.fixed)) out.push([trees.matrices[i * 16 + 12], trees.matrices[i * 16 + 14]]);
  }
  return out;
}

const exists = new Set(manifest.list.map(([tx, tz]) => `${tx},${tz}`));
const FOOT = new Set(['footway', 'path', 'steps', 'cycleway', 'pedestrian', 'track', 'bridleway', 'corridor', 'platform', 'crossing']);
function distance(p: ArrayLike<number>, x: number, z: number): number {
  let d = Infinity;
  for (let i = 2; i < p.length; i += 2) {
    const ax = p[i - 2], az = p[i - 1], dx = p[i] - ax, dz = p[i + 1] - az;
    const q = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    d = Math.min(d, Math.hypot(x - ax - dx * q, z - az - dz * q));
  }
  return d;
}

describe('dosazené stromy a přesahy sousedních dlaždic', () => {
  it('žádný neroste v domě ani ve vozovce, které zasahují od souseda', () => {
    const bad: string[] = [];
    for (const key of SPILL_TILES) {
      const [tx, tz] = key.split(',').map(Number);
      const around = [-1, 0, 1].flatMap((i) => [-1, 0, 1].flatMap((j) => (i || j) && exists.has(`${tx + i},${tz + j}`) ? [tile(tx + i, tz + j)] : []));
      const houses = around.flatMap((t) => t.buildings), roads = around.flatMap((t) => t.roads).filter((r) => !r.tunnel && !r.bridge && !FOOT.has(r.t));
      for (const [x, z] of randomTrees(tx, tz)) {
        // půl metru tolerance: kmen u zdi nebo u obrubníku nevadí
        const house = houses.find((h) => pointInRing(x, z, h.p) && !(h.holes ?? []).some((o) => pointInRing(x, z, o)) && distance([...h.p, h.p[0], h.p[1]], x, z) > 0.5);
        const road = roads.find((r) => r.w / 2 - distance(r.p, x, z) > 0.5);
        if (house || road) bad.push(`${key}: ${x.toFixed(1)};${z.toFixed(1)} ${house ? `dům ${house.id}` : `vozovka ${road!.id}`}`);
      }
    }
    expect(SPILL_TILES.length).toBeGreaterThan(0);
    expect(bad).toEqual([]);
  }, 60_000);
});
