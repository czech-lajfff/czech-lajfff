import { deepStrictEqual } from 'node:assert';
import { createHash, webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { loadBuildingIpr, iprDigest } from '../../src/data/ipr3d';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { APPEND_MAGIC } from '../../src/data/iprAppend.mjs';
import { PACK_MAGIC, isPackedIpr, unpackIprFile } from '../../src/data/iprPack.mjs';
import { decodeTerrain, unpackTerrainSync } from '../../src/data/worldCodec.mjs';
import { packIprFile } from '../../tools/ipr-3d/file-pack.mjs';
import { readCatalogs } from '../lib/ipr-catalog.mjs';

// D190: přenosový obal IPRZ. Otisky v katalogu (délka, SHA-256), piny IPRA a důkazy
// IPRP patří rozbaleným bajtům a zůstávají beze změny hodnot.
const dir = 'public/data/ipr-3d/';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const buffer = bytes => Uint8Array.from(bytes).buffer;
const tiles = readCatalogs().flatMap(g => g.manifest.tiles);
const coords = file => file.match(/-?\d+/g).map(Number);

// Obě kontroly čtou tutéž vydanou dlaždici. Dekodér dostává vlastní kopii.
const inputs = new Map();
function input(file) {
  if (!inputs.has(file)) {
    const disk = readFileSync(dir + file);
    inputs.set(file, { disk, plain: Buffer.from(unpackIprFile(buffer(disk))) });
  }
  return inputs.get(file);
}

afterEach(() => vi.unstubAllGlobals());

it('vydané soubory se rozbalí na bajty z katalogu a znovu zabalí shodně', () => {
  let packed = 0;
  for (const { file, bytes, sha256 } of tiles) {
    const { disk, plain } = input(file);
    expect(plain.length, file).toBe(bytes);
    expect(sha(plain), file).toBe(sha256);
    expect(packIprFile(plain).equals(disk), file).toBe(true);
    if (isPackedIpr(buffer(disk))) {
      packed++;
      expect(disk.length).toBeLessThan(plain.length);
    } else expect(disk.equals(plain)).toBe(true);
  }
  expect(packed).toBeGreaterThan(30);
});

it.each([0, 1, 2, 3])('starý formát bez obalu dekóduje stejné plochy, díl %i', part => {
  for (let i = part; i < tiles.length; i += 4) {
    const { file } = tiles[i];
    const { disk, plain } = input(file), [tx, tz] = coords(file.replace('.roofs', ''));
    if (!isPackedIpr(buffer(disk))) continue;
    deepStrictEqual(decodeIprTile(buffer(plain), tx, tz), decodeIprTile(buffer(disk), tx, tz), file);
  }
});

it('obal odmítne zkrácení, přebytek, jinou délku, neznámý úsek a vnoření', () => {
  const disk = readFileSync(dir + 't_0_-2.bin');
  expect(disk.readUInt32BE(0)).toBe(PACK_MAGIC);
  const bad = [disk.subarray(0, disk.length - 1), Buffer.concat([disk, Buffer.from([0])])];
  const longer = Buffer.from(disk);
  longer.writeUInt32LE(longer.readUInt32LE(8) + 1, 8);
  const fewer = Buffer.from(disk);
  fewer.writeUInt16LE(fewer.readUInt16LE(6) - 1, 6);
  const kind = Buffer.from(disk);
  kind[12] = 7;
  const version = Buffer.from(disk);
  version.writeUInt16LE(2, 4);
  for (const b of [...bad, longer, fewer, kind, version]) {
    expect(() => unpackIprFile(buffer(b))).toThrow();
    expect(() => decodeIprTile(buffer(b), 0, -2)).toThrow();
  }
  // Vrstva IPRA nesmí obsahovat obal: rozbaluje se jen celý vydaný soubor.
  const plain = Buffer.from(unpackIprFile(buffer(disk)));
  expect(plain.readUInt32BE(0)).toBe(APPEND_MAGIC);
  const prior = plain.subarray(16, 16 + plain.readUInt32LE(12)), wrapped = packIprFile(prior);
  expect(wrapped.readUInt32BE(0)).toBe(PACK_MAGIC);
  const nested = Buffer.concat([plain.subarray(0, 12), Buffer.alloc(4), wrapped, plain.subarray(16 + prior.length)]);
  nested.writeUInt32LE(wrapped.length, 12);
  expect(() => decodeIprTile(buffer(nested), 0, -2)).toThrow();
});

it('hra rozbalí, ověří otisk a teprve pak dekóduje; poškozený obal i otisk vedou na náhradu', async () => {
  vi.stubGlobal('crypto', webcrypto);
  const terrainBytes = unpackTerrainSync(readFileSync('public/data/terrain.bin'));
  const terrain = decodeTerrain(terrainBytes);
  const terrainSha = await iprDigest(terrainBytes);
  const file = 't_0_-2.bin', disk = readFileSync(dir + file), [tx, tz] = coords(file);
  const osm = async () => buffer(readFileSync('public/data/world/' + file));
  const load = async replace => {
    vi.stubGlobal('fetch', async url => {
      const name = String(url).split('ipr-3d/')[1];
      if (name === file && replace) return new Response(buffer(replace));
      return new Response(buffer(readFileSync(name ? dir + name : 'public/data/' + url)));
    });
    return loadBuildingIpr('/', tx, tz, terrain.waterLevelAsl, terrainSha, osm);
  };
  const good = await load();
  expect(good?.size).toBeGreaterThan(0);
  // Chybný otisk po rozbalení: změna doslovného bajtu (hlavička IPRA, verze) projde obalem, ne otiskem.
  const literal = Buffer.from(disk);
  expect(literal[12]).toBe(0);
  literal[12 + 2 + 4] ^= 1;
  expect(Buffer.from(unpackIprFile(buffer(literal))).length).toBe(Buffer.from(unpackIprFile(buffer(disk))).length);
  expect(await load(literal)).toBeNull();
  expect(await load(disk.subarray(0, disk.length - 3))).toBeNull();
  // Rozbalený soubor bez obalu (dřívější formát) má tentýž otisk a čte se stejně.
  expect(await load(Buffer.from(unpackIprFile(buffer(disk))))).toEqual(good);
});
