import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { layoutLamps } from '../../src/city/lampLayout';
import { decodeUnlitPaths } from '../../src/city/unlitPaths';
import type { RoadRec } from '../../src/data/types';
// @ts-expect-error nástroj pipeline bez typů
import { unlitPaths } from '../../tools/lib/unlitPaths.mjs';

const line = (lon0: number, lon1: number, lat = 50.05) => [0, 1, 2, 3, 4].map((i) => ({ lat, lon: lon0 + ((lon1 - lon0) * i) / 4 }));
const way = (id: number, tags: Record<string, string>, geometry = line(14.401, 14.404)) => ({ type: 'way', id, tags, geometry });

describe('cesty bez osvětlení', () => {
  it('vybere jen cesty s výslovným lit=no, bez údaje zůstanou osvětlené', () => {
    expect(unlitPaths([way(9, { highway: 'footway' }), way(5, { highway: 'path', lit: 'yes' }), way(7, { highway: 'service', lit: 'no' }),
      way(6, { highway: 'footway', lit: 'no' }), way(8, { highway: 'path' }), way(4, { highway: 'residential', lit: 'no' })])).toEqual([6, 7]);
  });

  it('neosvětlená cesta nedostane lampu, sousední ano', () => {
    const road = (id: number, z: number): RoadRec => ({ id, t: 'footway', w: 2.5, p: [0, z, 200, z] }) as unknown as RoadRec;
    const lamps = layoutLamps([road(1, 0), road(2, 100)], [], { unlit: new Set([1]) });
    expect(lamps.length).toBeGreaterThan(3);
    expect(lamps.every((l) => l.z > 90)).toBe(true);
  });

  it('dekóduje vydaný soubor a poškozený odmítne', () => {
    const ids = decodeUnlitPaths(JSON.parse(readFileSync('public/data/unlit-paths.json', 'utf8')));
    expect(ids.size).toBeGreaterThan(4000);
    expect([...decodeUnlitPaths({ v: 1, d: [5, 2, 3] })]).toEqual([5, 7, 10]);
    for (const bad of [null, {}, { d: 'x' }, { d: [1, -2] }, { d: [1.5] }]) expect(decodeUnlitPaths(bad).size).toBe(0);
  });
});
