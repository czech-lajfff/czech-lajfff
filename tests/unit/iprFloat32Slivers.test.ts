// Revize 981 B: trojúhelníky střech IPR, které po uložení do Float32 splynou nebo se převrátí.
import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { iprDigest, loadBuildingIpr } from '../../src/data/ipr3d';
import { decodeTerrain, decodeTile, tileFile, unpackTerrainSync } from '../../src/data/worldCodec.mjs';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof, isFloat32Sliver } from '../../src/world/iprRoof';

type Point = [number, number, number];
type Triangle = [Point, Point, Point];
const data = (file: string): ArrayBuffer => Uint8Array.from(readFileSync(new URL(`../../public/data/${file}`, import.meta.url))).buffer;

afterEach(() => vi.unstubAllGlobals());

describe('Mikroplochy střech IPR po Float32', () => {
  it('pozná trojúhelník, který ve Float32 splyne, a běžný ponechá', () => {
    // V 1 234 m je krok Float32 asi 0,12 mm: třetí vrchol 10 µm od přímky splyne s ní.
    const sliver: Triangle = [[1234.5, 20, -812.25], [1234.5, 20, -810.25], [1234.50001, 20, -811.25]];
    expect(isFloat32Sliver(sliver)).toBe(true);
    const normal: Triangle = [[1234.5, 20, -812.25], [1236.5, 20, -812.25], [1235.5, 21, -811.25]];
    expect(isFloat32Sliver(normal)).toBe(false);
    // Svislý líc (vikýř) má nulový průmět, ale nenulovou plochu: zůstává.
    const wall: Triangle = [[1234.5, 20, -812.25], [1236.5, 20, -812.25], [1235.5, 22, -812.25]];
    expect(isFloat32Sliver(wall)).toBe(false);
  });

  it('slot 265 (OSM 604257351, −1/1) vydá střechu bez mikroploch', async () => {
    vi.stubGlobal('crypto', webcrypto);
    vi.stubGlobal('fetch', async (url: string) => new Response(data(url.slice(1))));
    const terrainBytes = unpackTerrainSync(data('terrain.bin')), terrain = decodeTerrain(terrainBytes);
    const bytes = data(`world/${tileFile(-1, 1)}`);
    const bound = await loadBuildingIpr('/', -1, 1, terrain.waterLevelAsl, await iprDigest(terrainBytes), async () => bytes);
    const rec = decodeTile(bytes).buildings.find(b => b.id === 604257351)!;
    const faces = bound!.get(rec.id)!;
    expect(faces.length).toBeGreaterThan(0);
    const base = Math.min(...Array.from({ length: rec.p.length / 2 }, (_, i) => sampleHeight(terrain, rec.p[2 * i], rec.p[2 * i + 1])));
    const roof = fitIprRoof(rec, faces, base)!;
    expect(roof).not.toBeNull();
    for (const list of [roof.near, roof.far, roof.details]) expect(list.filter(isFloat32Sliver)).toEqual([]);
    expect(roof.near.length).toBeGreaterThan(0);
  });
});
