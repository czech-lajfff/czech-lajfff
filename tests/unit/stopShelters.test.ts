import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { decodeTile, FURN_KINDS } from '../../src/data/worldCodec.mjs';
import type { TileData } from '../../src/data/types';
// @ts-expect-error sdílený modul pipeline bez typů
import { SegIndex } from '../../tools/lib/furniture.mjs';
// @ts-expect-error sdílený modul pipeline bez typů
import { isShelterHouse, outlineShelters } from '../../tools/lib/shelterOutlines.mjs';

const KIND = FURN_KINDS.indexOf('shelter');
/** středy obrysů, které pipeline dřív stavěla jako domy */
const SPOTS = [[143.6, 844.6], [112.0, 863.3], [148.5, 838.4]] as const;

describe('přístřešky zastávek místo plných domů', () => {
  it('na Karlově náměstí stojí místo tří domů modely přístřešků', () => {
    const t = decodeTile(Uint8Array.from(readFileSync('public/data/world/t_0_1.bin')).buffer) as TileData, f = t.furn!;
    expect(t.buildings.filter((b) => [1471626404, 1471626405, 1471626406].includes(b.id!))).toEqual([]);
    for (const [x, z] of SPOTS) {
      let near = false;
      for (let i = 0; i < f.length && !near; i += 4) near = f[i + 2] === KIND && Math.hypot(f[i] - x, f[i + 1] - z) < 4;
      expect(near, `${x}; ${z}`).toBe(true);
    }
  });
});

describe('pravidlo pipeline pro obrys přístřešku', () => {
  const ring = [10, 5, 14, 5, 14, 6.5, 10, 6.5];
  const roads = new SegIndex(), rails = new SegIndex(), none = new SegIndex();
  roads.add([0, 0, 40, 0], 3, true);
  rails.add([0, 9, 40, 9], 1.3, false);

  it('jen obrys přístřešku, který není střecha', () => {
    const outlines = new Set([1, 2]);
    expect(isShelterHouse(1, 'yes', outlines)).toBe(true);
    expect(isShelterHouse(2, 'roof', outlines)).toBe(false);
    expect(isShelterHouse(3, 'yes', outlines)).toBe(false);
  });

  it('stojí na obrysu a otevírá se k bližší vozovce nebo koleji', () => {
    const facing = (at: number[]) => [Math.round(Math.sin(at[2])) + 0, Math.round(Math.cos(at[2])) + 0];
    const road = outlineShelters(ring, roads, none), rail = outlineShelters(ring, roads, rails);
    expect(road.slice(0, 2)).toEqual([12, 5.8]);
    expect(facing(road)).toEqual([0, -1]);
    expect(facing(rail)).toEqual([0, 1]);
  });

  it('z vozovky ustoupí k obrubníku a dlouhý obrys dostane víc kusů', () => {
    const on = outlineShelters([10, 1, 14, 1, 14, 2.5, 10, 2.5], roads, none);
    expect(on[1]).toBeCloseTo(3.95, 1);
    expect(outlineShelters([0, 5, 9, 5, 9, 6.5, 0, 6.5], roads, none)).toHaveLength(6);
  });
});
