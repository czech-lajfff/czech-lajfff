// Torza věžiček IPR, které má OSM jako dům v otvoru obrysu (Křižíkovy pavilony, výtahové nástavby paneláků).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import type { IprFace } from '../../src/data/ipr3d';
import { fitIprRoof } from '../../src/world/iprRoof';
import { dropTornDetails } from '../../src/world/iprTornDetails';

type Triangle = IprFace['points'];
/** kvádr bez dna: 2 trojúhelníky stropu a 8 stěn */
function box(x: number, z: number, size: number, low = 8, top = 20): Triangle[] {
  const c = [[x, z], [x + size, z], [x + size, z + size], [x, z + size]], p = (i: number, y: number): [number, number, number] => [c[i % 4][0], y, c[i % 4][1]];
  return [[p(0, top), p(1, top), p(2, top)], [p(0, top), p(2, top), p(3, top)],
    ...[0, 1, 2, 3].flatMap((i): Triangle[] => [[p(i, low), p(i + 1, low), p(i + 1, top)], [p(i, low), p(i + 1, top), p(i, top)]])];
}
const hole = [[10, 10, 14, 10, 14, 14, 10, 14]];
const keep = (all: Triangle[]) => all.filter((t) => t.every(([x, , z]) => !(x > 10 && x < 14 && z > 10 && z < 14)));

describe('roztržené nástavby IPR', () => {
  it('nástavba posunutá proti otvoru zmizí celá, komín a nástavba vedle otvoru zůstanou', () => {
    const torn = box(9.5, 9.5, 4), chimney = box(20, 20, 1), all = [...torn, ...chimney], kept = keep(all);
    expect(kept.length).toBeGreaterThan(chimney.length);
    expect(dropTornDetails(all, kept, hole)).toEqual(chimney);
    const touching = box(13.8, 13.8, 5), part = keep(touching);
    expect(part.length).toBeLessThan(touching.length);
    expect(dropTornDetails(touching, part, hole)).toBe(part);
  });
  it('dům bez otvoru a nástavba, kterou otvor neroztrhl, se nemění', () => {
    const all = box(0, 0, 4);
    expect(dropTornDetails(all, all, undefined)).toBe(all);
    const partial = all.slice(1);
    expect(dropTornDetails(all, partial, hole)).toBe(partial);
  });
  it('Křižíkovy pavilony 8C a 8D nemají nad střechou žádnou desku', () => {
    const ipr = decodeIprTile(new Uint8Array(readFileSync('public/data/ipr-3d/t_1_-5.bin')).slice().buffer, 1, -5);
    const { buildings } = decodeTile(readFileSync(`public/data/world/${tileFile(1, -5)}`));
    for (const [id, slot] of [[9113972, 12078], [381744478, 12077]]) {
      const roof = fitIprRoof(buildings.find((b) => b.id === id)!, ipr.get(slot)!, -1.3)!;
      expect(roof.near.length).toBeGreaterThan(10);
      expect(roof.details).toEqual([]);
      expect(Math.max(...roof.near.flat().map((p) => p[1]))).toBeLessThan(9);
    }
  });
});
