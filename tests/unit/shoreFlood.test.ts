import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { createWater } from '../../src/world/Environment';
import { walledShore } from '../../src/world/embankment';
import { groundWaterSampler } from '../../src/world/groundWater';
import { plantTile, treesAshore } from '../../src/world/planting';
import { sampleHeight } from '../../src/world/heightfield';
import { pointInRing } from '../../src/core/util';
import { RiverMask } from '../../src/world/river';
import { riverDepth } from '../../src/world/ultra/water/riverDepth';
import { readRiver } from '../../tools/lib/river-files.mjs';

const world = decodeBase(readFileSync('public/data/world/base.bin')), terrain = decodeTerrain(readFileSync('public/data/terrain.bin'));
const mask = new RiverMask(world.water, readRiver(), world.bbox), floorAt = (x: number, z: number) => sampleHeight(terrain, x, z);
const water = createWater(world.water, () => 0, mask, { bridges: [], floorAt, deckAt: () => undefined } as never);

describe('lem hladiny u břehu ve skutečných datech', () => {
  const at: [number, number][] = [];
  for (let x = -640; x < -520; x += 2) for (let z = 4180; z < 4400; z += 2) if (mask.shoreLevel(x, z) !== undefined) at.push([x, z]);
  it('brodí se jen při běžné hladině, za povodně platí zaplavení', () => {
    expect(at.length).toBeGreaterThan(20);
    const calm = mask.levels.slice(), high = calm.map((l) => l && l + 4);
    water.setRiverLevels(high);
    for (const [x, z] of at) expect(mask.shoreLevel(x, z)).toBeUndefined();
    water.setRiverLevels(calm);
    for (const [x, z] of at) expect(mask.shoreLevel(x, z)).toBeDefined();
  });
  it('kreslí se jen díly poblíž kamery', () => {
    const tris = (x: number, y: number, z: number) => { water.cullShore(new THREE.Vector3(x, y, z)); return water.mesh.geometry.drawRange.count / 3; };
    const none = tris(9000, 0, -9000), square = tris(-1224, 20, -89), bank = tris(-590, 5, 4320);
    expect(square - none).toBeLessThan(1000);
    expect(bank).toBeGreaterThan(none);
    expect(water.mesh.geometry.index!.count / 3).toBeGreaterThan(bank);
  });
  it('mapa hloubky pokračuje pod lem a nezdrží načítání', () => {
    const t = performance.now(), map = riverDepth(mask, floorAt), ms = performance.now() - t;
    console.log(`mapa hloubky ${map.width} × ${map.height}: ${ms.toFixed(0)} ms`);
    const shallow = at.filter(([x, z]) => map.data[Math.floor((z - map.z) / map.cell) * map.width + Math.floor((x - map.x) / map.cell)] < 128);
    expect(shallow.length / at.length).toBeGreaterThan(0.8);
  });
});

describe('dno pod hladinou není suché', () => {
  const river = new RiverMask(world.water, readRiver(), world.bbox);
  const drawn = createWater(world.water, () => 0, river, { bridges: [], floorAt, deckAt: () => undefined, walledAt: walledShore } as never);
  // hladina se kreslí podle obrysu, maska řeky je po 4 m hrubší
  const outlined = (x: number, z: number) => world.water.some((a) => a.k === 'water' && pointInRing(x, z, a.p) && !a.holes?.some((h) => pointInRing(x, z, h)));
  const dry = (x: number, z: number, deep: number) => {
    const pool = river.poolNear(x, z, 3);
    return !!pool && !river.isWater(x, z) && !river.shoreAt!(x, z) && floorAt(x, z) < river.levels[pool] - deep && !outlined(x, z);
  };
  it('u Karlova mostu na Kampě sahá voda ke zdi i po ustoupení cestám', () => {
    for (const tz of [-1, 0]) {
      const tile = decodeTile(readFileSync(`public/data/world/t_-2_${tz}.bin`));
      drawn.trimShore({ minX: -1000, minZ: tz * 500, maxX: -500, maxZ: tz * 500 + 500 }, tile.roads, tile.buildings);
    }
    // dřív se tu šlo po suchu až 2,5 m pod hladinu
    expect(river.shoreLevel(-860.36, 159.14)).toBeCloseTo(river.levels[3]);
    let deep = 0;
    for (let x = -885; x < -845; x++) for (let z = 120; z < 205; z++) if (dry(x, z, 1)) deep++;
    expect(deep).toBeLessThan(20);
  });
  it('v celém městě zbývá suché dno jen výjimečně', () => {
    let low = 0, bare = 0;
    for (const a of world.water) {
      if (a.k !== 'water') continue;
      for (const ring of [a.p, ...(a.holes ?? [])]) for (let i = 0; i < ring.length; i += 2) {
        const j = (i + 2) % ring.length, ex = ring[j] - ring[i], ez = ring[j + 1] - ring[i + 1], len = Math.hypot(ex, ez);
        for (let s = 2; s < len; s += 4) for (const side of [-1, 1]) {
          const x = ring[i] + (ex * s - side * ez * 2.5) / len, z = ring[i + 1] + (ez * s + side * ex * 2.5) / len;
          const pool = river.poolNear(x, z, 3);
          if (!pool || river.isWater(x, z) || floorAt(x, z) > river.levels[pool] - 0.5 || walledShore(x, z, false) || walledShore(x, z, true)) continue;
          // úzká zeď nebo ostrůvek mezi dvěma vodami (plavební komory, jezy) lem nemá
          if ([4, 6, 8].some((d) => river.isWater(ring[i] + (ex * s - side * ez * d) / len, ring[i + 1] + (ez * s + side * ex * d) / len))) continue;
          low++;
          if (!river.shoreAt!(x, z)) bare++;
        }
      }
    }
    console.log(`břeh pod hladinou 2,5 m za obrysem: ${low} míst, bez vody ${bare}`);
    expect(low).toBeGreaterThan(500);
    expect(bare / low).toBeLessThan(0.03);
  });
});

describe('rostliny ve skutečných datech', () => {
  const { sunk } = groundWaterSampler(world.water, terrain, world.bbox, readRiver());
  // Kampa, břeh u Janáčkova nábřeží, Stromovka u Císařského ostrova
  it.each([[-2, 0], [-2, 2], [0, -6]])('v dlaždici %i, %i nestojí ve vodě žádný strom ani keř', (tx, tz) => {
    const t = decodeTile(readFileSync(`public/data/world/t_${tx}_${tz}.bin`));
    const wet = () => { const out: number[][] = []; for (let i = 0; i < t.trees.length; i += 2) if (sunk(t.trees[i], t.trees[i + 1])) out.push([t.trees[i], t.trees[i + 1]]); return out; };
    const before = t.trees.length;
    expect(wet().length).toBeGreaterThan(0);
    treesAshore(t, 500, sunk);
    expect(wet()).toEqual([]);
    expect(t.trees.length).toBe(before);
    const p = plantTile(t, 500, floorAt, () => false, sunk)!, hedges = t.hedges.length / 6;
    for (let i = 0; i < p.count; i++) if (i < p.fixed - hedges || i >= p.fixed) expect(sunk(p.matrices[i * 16 + 12], p.matrices[i * 16 + 14])).toBe(false);
  });
});
