import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { Terrain } from '../../src/world/Terrain';
import { RiverMask } from '../../src/world/river';
import { joinRiver } from '../../src/world/riverPools.mjs';
import { plantTile } from '../../src/world/planting';
import { TREE_KINDS } from '../../src/world/treeKinds';
import { TREE_SHAPE } from '../../src/world/treeShapes';

const read = (f: string) => readFileSync(new URL(`../../public/data/${f}`, import.meta.url)), json = (f: string) => JSON.parse(read(f).toString());
const base = decodeBase(read('world/base.bin'));
const terrain = new Terrain(decodeTerrain(read('terrain.bin')), base.bbox, new RiverMask(base.water, joinRiver(json('river.json'), json('river-levels.json')), base.bbox), 1);
const DECK = 134468539;

// Povltavská nad Zenklovou, východní konec: tis přes lampu desky a živý plot přes chodník (dlaždice 7, −6).
describe('porost u východního konce nadjezdu Povltavské', () => {
  const run = (guard: boolean) => {
    const t = decodeTile(read('world/t_7_-6.bin'));
    // bez čísla mostu se pravidlo neuplatní, sázení mostů jinak nedbá: to je stav „před“
    if (!guard) for (const r of t.roads) if (r.id === DECK) r.id = 1;
    const p = plantTile(t, 500, (x, z) => terrain.heightAt(x, z), (x, z) => terrain.isWater(x, z))!;
    return Array.from({ length: p.count }, (_, i) => i).map((i) => { // vynechané stromy v matrices vůbec nejsou
      const m = p.matrices.subarray(16 * i, 16 * i + 16), kind = p.infos[3 * i], h = p.infos[3 * i + 2];
      return { key: [...m, ...p.infos.subarray(3 * i, 3 * i + 3)].join(), x: m[12], z: m[14], hedge: TREE_KINDS[kind] === undefined || TREE_KINDS[kind] === 'plot', kind, h };
    });
  };
  const before = run(false), after = run(true), kept = new Set(after.map((q) => q.key)), had = new Set(before.map((q) => q.key));
  const gone = before.filter((q) => !kept.has(q.key));

  it('ostatní porost se nepohne', () => {
    expect(after.filter((q) => !had.has(q.key))).toEqual([]);
  });

  it('zmizí jen kusy u konce mostu, mezi nimi tis u lampy a plot na chodníku', () => {
    expect(gone.length).toBeGreaterThan(3);
    expect(gone.length).toBeLessThan(25);
    for (const q of gone) expect(Math.hypot(q.x - 3762, q.z + 2605), `${q.x}, ${q.z}`).toBeLessThan(25);
    expect(gone.some((q) => Math.hypot(q.x - 3759.8, q.z + 2595.8) < 0.5)).toBe(true);
    expect(gone.some((q) => Math.hypot(q.x - 3766, q.z + 2610.1) < 0.5)).toBe(true);
  });

  it('nad lampami desky nezůstane koruna', () => {
    for (const [x, z] of [[3759.7, -2596.9], [3760.1, -2611.9]]) for (const q of after) {
      const shape = TREE_SHAPE[TREE_KINDS[q.kind]];
      if (shape && !q.hedge) expect(Math.hypot(q.x - x, q.z - z), `${q.x}, ${q.z}`).toBeGreaterThan(shape.radius * q.h / shape.height);
    }
  });
});
