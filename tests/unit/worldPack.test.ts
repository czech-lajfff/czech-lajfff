import { deepStrictEqual } from 'node:assert';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  WORLD_PACKED_VERSION,
  decodeBase,
  decodeLod,
  decodeOverview,
  decodeTile,
  encodeBase,
  encodeLod,
  encodeOverview,
  encodeTile,
  packWorld,
  unpackWorld,
  unpackWorldSync,
} from '../../src/data/worldCodec.mjs';

const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const WORLD_DIR = join(process.cwd(), 'public/data/world');

describe('komprese souborů světa (PLWT / PLWB / PLWL / PLWO v2)', () => {
  it('všech 575 dlaždic i base.bin, lod.bin a overview.bin jsou po zabalení a rozbalení bajtově shodné s v1', async () => {
    const files = readdirSync(WORLD_DIR).filter(f => f.endsWith('.bin')).sort();
    expect(files.length).toBeGreaterThan(500);
    expect(files).toContain('base.bin');
    expect(files).toContain('lod.bin');
    expect(files).toContain('overview.bin');

    let totalV1 = 0;
    let totalV2 = 0;
    for (const file of files) {
      const disk = readFileSync(join(WORLD_DIR, file));
      const v1 = unpackWorldSync(disk);
      const v2 = packWorld(v1);
      totalV1 += v1.byteLength;
      totalV2 += v2.byteLength;

      // Hlavička v2 má stejný magic, verzi 2 a délku v1
      const dv1 = new DataView(v1.buffer, v1.byteOffset, v1.byteLength);
      const dv2 = new DataView(v2.buffer, v2.byteOffset, v2.byteLength);
      expect(dv2.getUint32(0, true), file).toBe(dv1.getUint32(0, true));
      expect(dv2.getUint16(4, true), file).toBe(WORLD_PACKED_VERSION);
      expect(dv2.getUint32(8, true), file).toBe(v1.byteLength);

      // Synchronní rozbalení vrací bajtově shodnou v1
      const unpackedSync = unpackWorldSync(v2);
      expect(unpackedSync.byteLength, file).toBe(v1.byteLength);
      expect(Buffer.from(unpackedSync).equals(v1), file).toBe(true);
    }

    // Celková surová úspora musí být přes 55 % (19,48 → 8,06 MB raw, −58,6 %)
    expect(totalV2).toBeLessThan(totalV1 * 0.45);

    // Asynchronní rozbalení + nativní DecompressionStream('deflate') (prohlížečová cesta)
    for (const sample of ['base.bin', 'lod.bin', 'overview.bin', 't_0_0.bin', 't_-1_-1.bin', 't_-2_0.bin']) {
      const v1 = unpackWorldSync(readFileSync(join(WORLD_DIR, sample)));
      const v2 = packWorld(v1);
      const unpackedAsync = await unpackWorld(v2);
      expect(sha(unpackedAsync), sample).toBe(sha(v1));
      expect(Buffer.from(unpackedAsync).equals(v1), sample).toBe(true);

      // Ověření přes webový DecompressionStream('deflate') přímo na těle v2
      const stream = new Blob([v2.subarray(12)]).stream().pipeThrough(new DecompressionStream('deflate'));
      const inflated = new Uint8Array(await new Response(stream).arrayBuffer());
      expect(inflated.byteLength).toBeGreaterThan(0);
    }
  }, 60_000);

  it('otisky IPR (osm-links.json) souhlasí s rozbalenými bajty base.bin i dlaždic světa', () => {
    const links = JSON.parse(readFileSync(join(process.cwd(), 'public/data/ipr-3d/osm-links.json'), 'utf8')) as {
      sources: Record<string, string>;
    };
    const baseV1 = unpackWorldSync(readFileSync(join(WORLD_DIR, 'base.bin')));
    expect(sha(baseV1)).toBe(links.sources['world/base.bin']);
    expect(sha(unpackWorldSync(packWorld(baseV1)))).toBe(links.sources['world/base.bin']);

    const tileKeys = Object.keys(links.sources).filter(k => k.startsWith('world/t_')).slice(0, 15);
    expect(tileKeys.length).toBeGreaterThan(0);
    for (const key of tileKeys) {
      const file = key.slice('world/'.length);
      const v1 = unpackWorldSync(readFileSync(join(WORLD_DIR, file)));
      expect(sha(v1), key).toBe(links.sources[key]);
      expect(sha(unpackWorldSync(packWorld(v1))), key).toBe(links.sources[key]);
    }
  });

  it('komprese je deterministická a idempotentní, dekodéry čtou v1 i v2', () => {
    const sample = unpackWorldSync(readFileSync(join(WORLD_DIR, 't_0_0.bin')));
    const a = packWorld(sample);
    const b = packWorld(sample);
    expect(Buffer.from(a).equals(b)).toBe(true);
    expect(Buffer.from(packWorld(a)).equals(a)).toBe(true);

    const t = decodeTile(sample);
    deepStrictEqual(decodeTile(a), t);

    // encode* výchozím způsobem vytváří deterministickou v2, s compress: false v1
    const encV1 = encodeTile(t, { compress: false });
    const encV2 = encodeTile(t);
    expect(new DataView(encV1.buffer, encV1.byteOffset).getUint16(4, true)).toBe(1);
    expect(new DataView(encV2.buffer, encV2.byteOffset).getUint16(4, true)).toBe(WORLD_PACKED_VERSION);
    expect(Buffer.from(unpackWorldSync(encV2)).equals(encV1)).toBe(true);
    expect(Buffer.from(encodeTile(decodeTile(encV2))).equals(encV2)).toBe(true);
  });

  it('base.bin má stejný obsah v1 i v2 a výchozí komprese ho zmenší', () => {
    const bytes = unpackWorldSync(readFileSync(join(WORLD_DIR, 'base.bin')));
    const decoded = decodeBase(bytes);
    deepStrictEqual(decodeBase(packWorld(bytes)), decoded);
    expect(encodeBase(decoded, { compress: false }).length).toBeGreaterThan(encodeBase(decoded).length);
  });

  it('lod.bin má stejný obsah v1 i v2 a výchozí komprese ho zmenší', () => {
    const bytes = unpackWorldSync(readFileSync(join(WORLD_DIR, 'lod.bin')));
    const decoded = decodeLod(bytes);
    deepStrictEqual(decodeLod(packWorld(bytes)), decoded);
    expect(encodeLod(decoded, { compress: false }).length).toBeGreaterThan(encodeLod(decoded).length);
  });

  it('overview.bin má stejný obsah v1 i v2 a výchozí komprese ho zmenší', () => {
    const bytes = unpackWorldSync(readFileSync(join(WORLD_DIR, 'overview.bin')));
    const decoded = decodeOverview(bytes);
    deepStrictEqual(decodeOverview(packWorld(bytes)), decoded);
    expect(encodeOverview(decoded, { compress: false }).length).toBeGreaterThan(encodeOverview(decoded).length);
  });

  it('odmítne poškozená nebo zkrácená v2 data', async () => {
    const v2 = packWorld(unpackWorldSync(readFileSync(join(WORLD_DIR, 'base.bin'))));
    expect(() => unpackWorldSync(v2.subarray(0, 12))).toThrow();
    expect(() => unpackWorldSync(v2.subarray(0, 20))).toThrow();
    await expect(unpackWorld(v2.subarray(0, 20))).rejects.toThrow();
    const badLen = v2.slice();
    new DataView(badLen.buffer).setUint32(8, 0xffffffff, true);
    expect(() => unpackWorldSync(badLen)).toThrow();
    await expect(unpackWorld(badLen)).rejects.toThrow();
  });
});
