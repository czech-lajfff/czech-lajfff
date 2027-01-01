import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { Bridges } from '../../src/world/Bridges';
import { sampleHeight } from '../../src/world/heightfield';
import { RiverMask } from '../../src/world/river';
import { readRiver } from '../../tools/lib/river-files.mjs';
import type { Terrain } from '../../src/world/Terrain';
import heights from '../../src/data/bridgeDeckHeights.json';
import data from '../../src/data/negrelliViaduct.json';
import { NEGRELLI_ANCHOR, negrelliAnchorLid, negrelliAxis, negrelliMasonry, negrelliProfile, negrelliRails, parapetRuns, type MasonryWall } from '../../src/world/negrelliViaduct';

const flat = { heightAt: () => 2, waterLevelAsl: 185.1 };

describe('Negrelliho viadukt', () => {
  it('má výšku desky z DMP pro každou mostní kolej', () => {
    for (const id of negrelliRails) expect((heights.decks as Record<string, { asl: number }>)[id]?.asl, String(id)).toBeGreaterThan(194);
  });
  it('severní rampa klesá plynule od desky k terénu', () => {
    const p = negrelliAxis(1124807714, [1375, -1216, 1370, -1240]);
    expect(p.length).toBe(6);
    const out = [0, 0, 0];
    negrelliProfile(1124807714, p, out, { ...flat, heightAt: (_x, z) => (z < -1250 ? 8.7 : 2) });
    expect(out[0]).toBeCloseTo(9.2, 1);
    expect(out[1]).toBeCloseTo(9.2, 1);
    expect(out[2]).toBeCloseTo(8.75, 1);
  });
  it('spojovací rameno stoupá mezi konci cesty', () => {
    const out = [0, 0];
    negrelliProfile(759403617, [1584, -229, 1650, -195], out, flat);
    expect(out[0]).toBeCloseTo(10.2, 1);
    expect(out[1]).toBeCloseTo(10.5, 1);
  });
  it('pilíře neleží blíž než 6 m od sebe', () => {
    const p = data.piers;
    for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) expect(Math.hypot(p[i][0] - p[j][0], p[i][1] - p[j][1])).toBeGreaterThan(6);
  });
  it('závěs u Bubenské snižuje jen u této adresy pod podhled', () => {
    expect(negrelliAnchorLid(NEGRELLI_ANCHOR.x, NEGRELLI_ANCHOR.z, 8.4, 8.75)).toBeCloseTo(8.3);
    expect(negrelliAnchorLid(0, 0, 8.4, 8.75)).toBe(8.75);
    expect(negrelliAnchorLid(NEGRELLI_ANCHOR.x, NEGRELLI_ANCHOR.z, undefined, 8.75)).toBe(8.75);
  });
  it('uzavře poprsní zdí obě strany i volné konce desky, ale ne navázání kolejí', () => {
    const parapets = (rails: { id: number; p: number[] }[]) => {
      const walls: MasonryWall[] = [];
      negrelliMasonry(flat, () => 10, walls, () => {}, rails);
      // Opěry a pilíře končí pod deskou, poprsní zdi 1,1 m nad ní.
      return walls.filter(w => w.top > 10.5);
    };
    const one = parapets([{ id: 239776761, p: [0, 0, 20, 0] }]);
    expect(one.filter(w => w.ax === w.bx).map(w => w.ax).sort((a, b) => a - b)).toEqual([0, 20]);
    expect(one.filter(w => w.az === w.bz).map(w => w.az)).toEqual(expect.arrayContaining([-2.4, 2.4]));
    const joined = parapets([{ id: 239776761, p: [0, 0, 20, 0] }, { id: 239776747, p: [20, 0, 40, 0] }]);
    expect(joined.filter(w => w.ax === w.bx).map(w => w.ax).sort((a, b) => a - b)).toEqual([0, 40]);
  });
});

describe('průjezdný profil na viaduktu', () => {
  let runs: ReturnType<typeof parapetRuns>;
  beforeAll(() => {
    const data = (file: string) => readFileSync('public/data/' + file);
    const base = decodeBase(data('world/base.bin')), dmr = decodeTerrain(data('terrain.bin'));
    // Stejná náhrada terénu jako v bridgeLod.test.ts.
    const water = new RiverMask(base.water, readRiver(), base.bbox);
    const terrain = {
      bbox: base.bbox, water, data: dmr, streetTop: () => undefined, heightAt: (x: number, z: number) => sampleHeight(dmr, x, z), bankAt: (x: number, z: number) => sampleHeight(dmr, x, z), isWater: (x: number, z: number) => water.isWater(x, z),
      waterLevelAt: (x: number, z: number) => water.levelAt(x, z), waterLevelAsl: dmr.waterLevelAsl,
    } as unknown as Terrain;
    const bridges = new Bridges(base, terrain);
    runs = parapetRuns(terrain, (x, z) => bridges.deckAt(x, z), base.bridgeRails.filter(r => negrelliRails.has(r.id)));
  }, 60_000);

  it('po celé délce nestojí žádná viditelná zeď blíž než 1,7 m k ose koleje ani jejímu pokračování po zemi', () => {
    expect(runs.segments.length).toBeGreaterThan(100);
    const bad: string[] = [];
    for (const [a, b] of runs.segments) {
      const count = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) * 2));
      for (let k = 0; k <= count; k++) {
        const x = a.x + (b.x - a.x) * k / count, z = a.z + (b.z - a.z) * k / count;
        if (runs.clear.some(({ line }) => line.project(x, z).d < 1.7)) { bad.push(`${x.toFixed(1)},${z.toFixed(1)}`); break; }
      }
    }
    expect(bad).toEqual([]);
  });
});
