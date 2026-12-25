import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  FORMAT_VERSION,
  TERRAIN_PACKED_VERSION,
  decodeTerrain,
  encodeTerrain,
  packTerrain,
  unpackTerrain,
  unpackTerrainSync,
} from '../../src/data/worldCodec.mjs';
// @ts-expect-error prohlížečová větev bez deklarací
import { inflateAsync as inflateBrowser } from '../../src/data/terrainZlibBrowser.mjs';

const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

describe('komprese terénu (PLTR v2: 2D prediktor + ZigZag + zlib)', () => {
  it('vydané terrain.bin a region/terrain.bin jsou v2, deterministicky zabalené a bajtově shodné po rozbalení', async () => {
    const manifest = JSON.parse(readFileSync('public/data/ipr-3d/manifest.json', 'utf8'));
    for (const file of ['public/data/terrain.bin', 'public/data/region/terrain.bin']) {
      const disk = new Uint8Array(readFileSync(file));
      const dv = new DataView(disk.buffer, disk.byteOffset, disk.byteLength);
      expect(dv.getUint16(4, true), file).toBe(TERRAIN_PACKED_VERSION);

      const syncUnpacked = unpackTerrainSync(disk);
      const asyncUnpacked = await unpackTerrain(disk);
      expect(Buffer.from(asyncUnpacked).equals(Buffer.from(syncUnpacked)), file).toBe(true);
      expect(new DataView(syncUnpacked.buffer, syncUnpacked.byteOffset, syncUnpacked.byteLength).getUint16(4, true)).toBe(FORMAT_VERSION);

      // Znovu zabalený soubor musí být bajtově shodný s vydaným (determinismus).
      const repacked = packTerrain(syncUnpacked);
      expect(Buffer.from(repacked).equals(Buffer.from(disk)), file).toBe(true);
      expect(disk.byteLength, file).toBeLessThan(syncUnpacked.byteLength / 2);

      // Dekódování v1 i v2 vrátí přesně stejné výšky i hlavičku.
      const fromV1 = decodeTerrain(syncUnpacked);
      const fromV2 = decodeTerrain(disk);
      expect(fromV2.x0).toBe(fromV1.x0);
      expect(fromV2.z0).toBe(fromV1.z0);
      expect(fromV2.cell).toBe(fromV1.cell);
      expect(fromV2.nx).toBe(fromV1.nx);
      expect(fromV2.nz).toBe(fromV1.nz);
      expect(fromV2.waterLevelAsl).toBe(fromV1.waterLevelAsl);
      expect(Buffer.from(fromV2.heights.buffer).equals(Buffer.from(fromV1.heights.buffer)), file).toBe(true);

      // Prohlížečová větev přes DecompressionStream rozbalí tytéž roviny jako Node zlib.
      const browserPlanes = await inflateBrowser(disk.subarray(36));
      expect(browserPlanes.byteLength, file).toBe(fromV1.nx * fromV1.nz * 2);

      if (file === 'public/data/terrain.bin') {
        expect(sha(syncUnpacked)).toBe(manifest.terrainSha256);
      } else {
        expect(sha(syncUnpacked)).toBe('1c59a3708e23efd4a80b23ead9972337f2784d2629746d667a4adb8271d97012');
      }
    }
  });

  it('kulatý převod v1 ↔ v2 je bezztrátový včetně krajních hodnot Int16 a skoků přes ±32767', async () => {
    const sample = {
      x0: -50.5, z0: 120.2, cell: 10, nx: 4, nz: 3, waterLevelAsl: 185.1,
      heights: [
        -3276.7, 3276.7, -3276.7, 0,
        3276.7, -3276.7, 15.3, -12.4,
        0, 3276.7, -3276.7, 3276.7,
      ],
    };
    const v1 = encodeTerrain(sample, { compress: false });
    const v2 = encodeTerrain(sample);
    expect(new DataView(v1.buffer).getUint16(4, true)).toBe(FORMAT_VERSION);
    expect(new DataView(v2.buffer).getUint16(4, true)).toBe(TERRAIN_PACKED_VERSION);

    expect(Buffer.from(unpackTerrainSync(v2)).equals(Buffer.from(v1))).toBe(true);
    expect(Buffer.from(await unpackTerrain(v2)).equals(Buffer.from(v1))).toBe(true);
    expect(Buffer.from(unpackTerrainSync(v1)).equals(Buffer.from(v1))).toBe(true);
    expect(Buffer.from(await unpackTerrain(v1)).equals(Buffer.from(v1))).toBe(true);

    const d1 = decodeTerrain(v1), d2 = decodeTerrain(v2);
    expect(Array.from(d2.heights)).toEqual(Array.from(d1.heights));
  });

  it('odmítne neplatnou hlavičku, příznaky, zkrácený nebo poškozený proud', async () => {
    const v2 = encodeTerrain({ x0: 0, z0: 0, cell: 10, nx: 3, nz: 3, waterLevelAsl: 185, heights: [1, 2, 3, 4, 5, 6, 7, 8, 9] });
    const badMagic = v2.slice(); badMagic[0] ^= 1;
    const badVer = v2.slice(); new DataView(badVer.buffer).setUint16(4, 3, true);
    const badFlags = v2.slice(); new DataView(badFlags.buffer).setUint16(6, 1, true);
    const shortHdr = v2.subarray(0, 20);
    const emptyBody = v2.subarray(0, 36);
    const truncated = v2.subarray(0, v2.byteLength - 3);
    const flipped = v2.slice(); flipped[flipped.byteLength - 1] ^= 0xff;
    for (const bad of [badMagic, badVer, badFlags, shortHdr, emptyBody, truncated, flipped]) {
      expect(() => unpackTerrainSync(bad)).toThrow();
      await expect(unpackTerrain(bad)).rejects.toThrow();
    }
  });
});
