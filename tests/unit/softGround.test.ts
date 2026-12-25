import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AreaRec, RoadRec } from '../../src/data/types';
import { decodeTile, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { pointInRing } from '../../src/core/util';
import { softGround } from '../../src/world/softGround';

const box = (x0: number, z0: number, x1: number, z1: number) => new Float32Array([x0, z0, x1, z0, x1, z1, x0, z1]);
const area = (k: AreaRec['k'], p: Float32Array, more: Partial<AreaRec> = {}): AreaRec => ({ id: 1, k, p, ...more });
const road = (t: string, w: number, z: number, more: Partial<RoadRec> = {}): RoadRec => ({ id: 2, t, w, p: new Float32Array([-50, z, 50, z]), ...more });
const at = (areas: AreaRec[], roads: RoadRec[], x: number, z: number, snow = 0, unpaved: boolean | null = null) => softGround([{ data: { areas, roads } }], x, z, snow, () => unpaved);
const park = area('park', box(-50, -50, 50, 50));

describe('měkká zem pod kolečky', () => {
  it('tráva a písek brzdí, dvůr, náměstí a zpevněné hřiště v parku ne', () => {
    expect(at([park], [], 0, 0)).toBe(true);
    expect(at([], [], 0, 0)).toBe(false);
    expect(at([area('square', box(-9, -9, 9, 9))], [], 0, 0)).toBe(false);
    expect(at([park, area('pitch_hard', box(-9, -9, 9, 9))], [], 0, 0)).toBe(false);
    expect(at([area('pitch_sand', box(-9, -9, 9, 9))], [], 0, 0)).toBe(true);
    expect(at([{ ...park, holes: [box(-5, -5, 5, 5)] }], [], 0, 0)).toBe(false);
  });
  it('skatepark bez údaje o povrchu je zpevněný, víceúčelové hřiště ne', () => {
    const files = { 1177592202: 't_0_-5', 1551944281: 't_-9_7', 1089652153: 't_-7_10', 167261387: 't_-12_8' };
    const soft = Object.entries(files).map(([id, file]) => {
      const { areas } = decodeTile(unpackWorldSync(readFileSync(`public/data/world/${file}.bin`)));
      const a = areas.find((v) => v.id === Number(id))!, x = [...a.p].filter((_, i) => !(i % 2)), z = [...a.p].filter((_, i) => i % 2);
      expect(a.k).toBe('pitch');
      const inside: boolean[] = [];
      for (let u = Math.min(...x); u < Math.max(...x); u++) for (let v = Math.min(...z); v < Math.max(...z); v++) if (pointInRing(u, v, a.p)) inside.push(at(areas, [], u, v));
      expect(inside.length).toBeGreaterThan(20);
      return [Number(id), inside.filter(Boolean).length / inside.length];
    });
    expect(Object.fromEntries(soft)).toEqual({ 1177592202: 0, 1551944281: 0, 1089652153: 0, 167261387: 1 });
  });
  it('cesta parkem platí jen ve své šířce a podle svého povrchu', () => {
    expect(at([park], [road('footway', 3, 0)], 0, 1.4)).toBe(false);
    expect(at([park], [road('footway', 3, 0)], 0, 1.7)).toBe(true);
    expect(at([park], [road('footway', 3, 0)], 0, 0, 0, true)).toBe(true); // štěrk podle OSM
    expect(at([park], [road('path', 2, 0)], 0, 0)).toBe(true);
    expect(at([park], [road('path', 2, 0)], 0, 0, 0, false)).toBe(false);
  });
  it('ulice má i chodník, i kdyby nejbližší pěšina byla nezpevněná', () => {
    expect(at([park], [road('residential', 6, 0)], 0, 4.5, 0, true)).toBe(false);
    expect(at([park], [road('residential', 6, 0)], 0, 5.5)).toBe(true);
    expect(at([park], [road('residential', 6, 0, { tunnel: 1 })], 0, 0)).toBe(true);
  });
  it('ve sněhu se jede jen po cestách', () => {
    expect(at([], [], 0, 0, 0.6)).toBe(true);
    expect(at([], [road('residential', 6, 0)], 0, 0, 0.6)).toBe(false);
    expect(at([], [road('footway', 3, 0)], 0, 0, 0.6)).toBe(false);
  });
});
