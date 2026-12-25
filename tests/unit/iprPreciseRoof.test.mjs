import { shellFaces } from '../../tools/ipr-3d/shell.mjs';
import { crossingProofs } from '../../tools/ipr-3d/crossings.mjs';
import { ringPanels } from '../../tools/ipr-3d/ring-panels.mjs';
import { stablePanel } from '../../src/data/iprStable.mjs';
import { contractSurface } from '../../tools/ipr-3d/contract-surface.mjs';
import { planeSurface } from '../../tools/ipr-3d/plane-surface.mjs';
import { interiorFans } from '../../tools/ipr-3d/interior-fan.mjs';
import { alignedSurface } from '../../tools/ipr-3d/short-edge.mjs';
import { patchSurface } from '../../tools/ipr-3d/patch-surface.mjs';
import { beforeD106, beforeD101, beforeD100 as restoreBudget } from '../lib/ipr-before-d87.mjs';
import { beforeD182 } from '../lib/ipr-before-d182.mjs';
import { pairEdges } from '../../tools/ipr-3d/paired-edges.mjs';
import { crossings, eaves, paired, meshes, additions, patches, localRoofs, recodeIndices } from '../../src/data/iprPreciseCut.mjs';
import { roofFile } from '../lib/ipr-catalog.mjs';
import { importWorldWorker } from '../offline/import-world-worker.mjs';
import { repairSkin } from '../../tools/ipr-3d/repair-skin.mjs';
import { createHash, webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Ray, Vector3 } from 'three';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { bindIprBuildingTile, decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { expandIprBlock } from '../../src/data/iprCompactBlock.mjs';
import { PRECISE_MAGIC, preciseSlots } from '../../src/data/iprPreciseRoof.mjs';
import { decodeLod, decodeTerrain, decodeTile, encodeLod, unpackTerrainSync, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry, buildTileQuadrants } from '../../src/world/buildingGeometry';
import { fitIprRoof, fitRidgeRoofs } from '../../src/world/iprRoof';
import { sampleHeight } from '../../src/world/heightfield';
import { batchCatalog } from '../../tools/ipr-3d/batches.mjs';
import { matchBuildingWindow, readBuildingSheets } from '../../tools/ipr-3d/building-sheets.mjs';
import { cross } from '../../tools/ipr-3d/geometry.mjs';
import { acceptedObjects } from '../../tools/ipr-3d/pilot.mjs';
import { josefovPlateCut, nerudovaCut, rytirskaPlateCuts, trzistePlateCuts, vaclavskePlateCut, verifyPreciseInputs } from '../../tools/ipr-3d/precise-roof.mjs';
import { trzisteCourtyard } from '../../tools/ipr-3d/trziste-cuts.mjs';
import { rytirskaCut, rytirskaFans } from '../../tools/ipr-3d/rytirska-cuts.mjs';
import { iprToLocal } from '../../tools/ipr-3d/projection.mjs';
import { partyWalls } from '../../tools/ipr-3d/party-walls.mjs';
import { coverage } from '../../tools/ipr-3d/roof-overlap.mjs';
import { openShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { rawDirectory } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import batch from '../../tools/ipr-3d/batches/t_2_0.json';
import proofs from '../../tools/ipr-3d/borders/t_2_0.json';

const slot = 2694, id = 30761523, file = 't_2_0.bin';
const read = path => readFileSync('public/data/' + path);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const bytes = read('ipr-3d/' + file), world = read('world/' + file);
const decode = b => decodeIprTile(Uint8Array.from(b).buffer, 2, 0);
const groups = decode(bytes), faces = groups.get(slot);
// D187: nad IPRP Bolzanovy je vrstva IPRA s novými díly 2/0. Formát IPRP se ověřuje na připnutém souboru pod ní.
const precise = beforeD182(bytes);
const terrain = decodeTerrain(read('terrain.bin'));
const rec = decodeTile(world).buildings.find(b => b.id === id);
const lod = decodeLod(read('world/lod.bin')).tiles.find(t => t.tx === 2 && t.tz === 0);
const height = (x, z) => sampleHeight(terrain, x, z);
const ring = Array.from({ length: rec.p.length / 2 }, (_, i) => [rec.p[i * 2], rec.p[i * 2 + 1]]);
const levels = ring.map(([x, z]) => height(x, z));
const base = Math.min(...levels);
const at = 16 + precise.readUInt32LE(12);

it.each([
  [0, 1, 'b9c93fc7d71b653c49cc206fd3f2849f11930411dd87a659b1318b8a90d13e27'],
  [-2, 0, '544a48832cf0c0075cab0e1885e15e0087bdb5e925121024e0c5642e6db67062'],
  [-5, -1, '7bc7b58d6441a449817825186ae615ae0ce3d36f2f6f7ad17d9b80f530475f0f'],
  [-4, -1, '601f1f106b118a5e1e17d36fdb42b720d2b7cc27d802941d7f04e3be52df9e8e'],
  [0, 0, 'b703825be3e89fcf6ad168a3f8ae57ce0f996e665771bba0fcf1ccfe3913569d'],
  [-3, 1, '85683657bf156a1eeef14f81d91c1c943a853fdb03ae3b41635c62329da92b3f'],
  [1, 1, '48b96cf76cea4f40403775113cdcc11c50b0c70f36350762e0eca8232dd4a2c1'],
])('D101 a D104 %i/%i obnoví původní bajty i pořadí všech líců', (tx, tz, hash) => {
  const bytes = beforeD106(read('ipr-3d/t_' + tx + '_' + tz + '.bin'));
  if (tx === 1 && tz === 1) {
    // Nový blok 1445 pouze navazuje na původní 1444 v témže formátu.
    expect(sha(bytes.subarray(0, 20671))).toBe('98c4cde85798d16956e0aa8a3ad3ad1e9b2b072f795541fcabb9ba12ae22d38e');
  }
  const prior = beforeD101(bytes);
  expect(sha(prior)).toBe(hash);
  expect(bytes.readUInt16LE(4)).toBe(11);
  const decode = b => decodeIprTile(Uint8Array.from(b).buffer, tx, tz);
  const old = decode(prior), current = decode(bytes);
  // Záměna vnější verze ani přepsání vnitřního IPRC na jinou verzi
  // nesmí projít, ani když zůstane délka a umístění řezu zachované.
  const legacy = Buffer.from(bytes);
  legacy.writeUInt16LE(prior.readUInt16LE(4), 4);
  expect(() => decode(legacy)).toThrow();
  if (tx === -4 || tx === 0) {
    const bad = Buffer.from(bytes);
    const offset = tx === -4 ? 16 : 32;
    bad.writeUInt16LE(tx === -4 ? 2 : 1, offset + 4);
    expect(() => decode(bad)).toThrow();
  }
  const specs = patches.filter(r => r.tx === tx && r.tz === tz);
  expect([...current.keys()]).toEqual([...old.keys(), ...specs.map(r => r.slot)]);
  for (const [k, faces] of old) expect(current.get(k)).toEqual(faces);
  let start = specs[0].base;
  for (const { vertices, faces } of specs) {
    const flags = start + 10 + vertices * 10;
    for (const i of [4, 6, 8, 10, 12, start, start+2, start+4, start+6, start+7, start+8, start+9,
      start+13, flags, flags+faces]) {
      const bad = Buffer.from(bytes);
      bad[i] ^= 128;
      expect(() => decode(bad)).toThrow();
    }
    expect(() => decode(bytes.subarray(0, start))).toThrow();
    start = flags + 4 * faces;
  }
  expect(start).toBe(bytes.length);
  expect(() => decode(bytes.subarray(0, -1))).toThrow();
  expect(() => decode(Buffer.concat([bytes, Buffer.alloc(1)]))).toThrow();
});

function beforeD100(tx, tz) {
  return restoreBudget(read('ipr-3d/' + roofFile('t_' + tx + '_' + tz + '.bin')));
}

it.each([[-1,-1,32], [-1,0,32], [1,-1,16]])('D100 %i/%i odmítne cizí a nekanonické indexy', (x, z, start) => {
  const prior = beforeD100(x, z);
  const current = beforeD106(read('ipr-3d/t_' + x + '_' + z + '.bin'));
  const bytes = Buffer.from(prior);
  recodeIndices(new DataView(bytes.buffer, bytes.byteOffset, bytes.length), x, z, true);
  expect(bytes.subarray(start).equals(current.subarray(start, bytes.length))).toBe(true);
  const bad = at => {
    const b = Buffer.from(current);
    b[at] = 254;
    expect(() => decodeIprTile(Uint8Array.from(b).buffer, x, z)).toThrow();
  };
  const n = bytes.readUInt16LE(start + 10);
  let refs = start + 12 + n * 6;
  for (let i = 0; i < n; i++) refs += 6 * bytes.readUInt16LE(start + 14 + i*6) + bytes.readUInt16LE(start + 16 + i*6);
  for (const i of [4, 6, 8, 10, 14, 16]) bad(start + i);
  bad(refs);
  const duplicate = Buffer.from(current);
  // První odkaz na vrchol 0 musí být značka 255, nikdy přímá pozice 0.
  duplicate[refs] = 0;
  expect(() => decodeIprTile(Uint8Array.from(duplicate).buffer, x, z)).toThrow();
});

it.each([
  [-3, -1, '55c4eab4085b7cacd3557ad235c8ff733092e9514b3eace5e5bf2c2baf20e3d6'],
  [-1, -1, 'a7ae80582c989fc70b1feed9e029437e211f14831b48a5bda1ccfc1c71d2c19c'],
  [1, -1, '556657312a691f8cc55427b30d8aee3438824ab805da6adde2726837803e8a00'],
  [-3, 0, '0503562d490e1fca3524ac4f61b4d1154922d237e846426ebda4054f460c0562'],
  [-2, 0, 'b9aa7a4eb17e86f31e072b32aa925808c5e41b88d03dd2c0f0907bb6d87b15cc'],
  [-1, 0, '7976893079e00d3f9f44b9b7c7e9a0cca394d560f0e5f80cccd3b1912eafedaa'],
  [0, 0, '70551d95cf365b2b33fa40a4d9a4e42598bbd9839bedac2f4aeb688ca69fdb42'],
  [1, 0, '17eccfa07d621d29577c662b5f84e429543818b960fd702416a521c2359ae872'],
  [1, 1, '409cbd7e8c7d71daeddc3a65098ce8137cbe3ea4d1cd1cfe3efa9821d6769f0f'],
])('D100 %i/%i obnoví původní bajty i pořadí všech líců', (tx, tz, hash) => {
  const prior = beforeD100(tx, tz);
  expect(sha(prior)).toBe(hash);
  const bytes = beforeD101(read('ipr-3d/t_' + tx + '_' + tz + '.bin'));
  expect(bytes.readUInt16LE(4)).toBe(10);
  const decode = b => decodeIprTile(Uint8Array.from(b).buffer, tx, tz);
  const old = decode(prior), current = decode(bytes);
  const specs = additions.filter(r => r.tx === tx && r.tz === tz);
  expect([...current.keys()]).toEqual([...old.keys(), ...specs.map(r => r.slot)]);
  for (const [k, faces] of old) expect(current.get(k)).toEqual(faces);
  let start = specs[0].base;
  for (const { vertices, faces } of specs) {
    const flags = start + 10 + vertices * 10;
    for (const i of [4, 6, 8, 10, 12, start, start+2, start+4, start+6, start+7, start+8, start+9,
      start+13, flags, flags+faces]) {
      const bad = Buffer.from(bytes);
      bad[i] ^= 128;
      expect(() => decode(bad)).toThrow();
    }
    expect(() => decode(bytes.subarray(0, start))).toThrow();
    start = flags + 4 * faces;
  }
  expect(start).toBe(bytes.length);
  expect(() => decode(bytes.subarray(0, -1))).toThrow();
  expect(() => decode(Buffer.concat([bytes, Buffer.alloc(1)]))).toThrow();
});

function beforeD98(tx, tz) {
  const bin = beforeD100(tx, tz);
  const spec = meshes.find(r => r.tx === tx && r.tz === tz);
  if (!spec) return bin;
  if (spec.version === 1) return bin.subarray(16, spec.base);
  const old = Buffer.from(bin.subarray(0, spec.base));
  old.writeUInt16LE(spec.version, 4);
  return old;
}

it.each([
  [-2, 1, '2fb1e0f7f61795aeb9cb4a5c8856b79b5018332dfcf7dbde00e849fd25c14860'],
  [-3, -1, 'bbd6049b886daf718d67122e73abe6c1e53e521bd3b34478bb7190fe79218440'],
  [-3, 0, '3f3dfc84ed09517362775b87771e98ae9f9b671c65c8a6103f5b5fe302cd1d11'],
  [-4, -1, '2aac5580488243ee1d935f488dba196ca1fbdfecce4681c8296defa5bb23781a'],
  [0, 2, '3f876df9995ee60f7ece8fafb5719bc83fab94147452cb607f71be6b6b3fe61a'],
  [1, -1, '0ba1c29c16f32d3ddf4f79cadc452e0c892ff51beb9e8ebb3557b9fcdc9e7b38'],
  [0, 1, '7e072c1e4449d8a92f773edd5909cebf1b73ab77366a55ad532e9875b3884f59'],
  [-3, 1, '213f2b83e7875f0159a53f30087f6ca58367bd006667d85f1d864105bd80d552'],
])('D98–99 a D105 %i/%i obnoví základ, zkontroluje pořadí a odmítne poškozené bloky', (tx, tz, hash) => {
  const prior = beforeD98(tx, tz);
  expect(sha(prior)).toBe(hash);
  const bytes = beforeD100(tx, tz);
  expect(bytes.readUInt16LE(4)).toBe(9);
  const decode = b => decodeIprTile(Uint8Array.from(b).buffer, tx, tz);
  const old = decode(prior), current = decode(bytes);
  const specs = meshes.filter(r => r.tx === tx && r.tz === tz);
  expect([...current.keys()]).toEqual([...old.keys(), ...specs.map(r => r.slot)]);
  for (const [k, faces] of old) expect(current.get(k)).toEqual(faces);
  let start = specs[0].base;
  for (const { slot, vertices, faces } of specs) {
    if (slot === 4540) {
      // Západní Nerudova byla ve v9 už před přidáním tohoto bloku.
      expect(sha(bytes.subarray(0, start))).toBe('bcdcfb464c6646aaa22f79db8ec043be6d1e78e02bc32efc232e739058cd8e94');
    }
    if (slot === 3906) {
      const away = current.get(slot).flatMap(f => f.points).filter(p => p[2] > 0).length;
      expect(3 * faces - away).toBeGreaterThan(255);
      expect(bytes[start + 9]).toBe(away);
      const swapped = Buffer.from(bytes);
      swapped[start + 9] = (3 * faces - away) % 256;
      expect(() => decode(swapped)).toThrow();
    }
    const flags = start + 10 + vertices * 10;
    for (const i of [4, 6, 8, 10, 12, start, start+2, start+4, start+6, start+7, start+8, start+9,
      start+13, flags, flags+faces]) {
      const bad = Buffer.from(bytes);
      bad[i] ^= 128;
      expect(() => decode(bad)).toThrow();
    }
    expect(() => decode(bytes.subarray(0, start))).toThrow();
    start = flags + 4 * faces;
  }
  expect(start).toBe(bytes.length);
  expect(() => decode(bytes.subarray(0, -1))).toThrow();
  expect(() => decode(Buffer.concat([bytes, Buffer.alloc(1)]))).toThrow();
});

function beforeD97(tx, tz) {
  const bin = beforeD98(tx, tz);
  const spec = paired.find(r => r.tx === tx && r.tz === tz);
  if (!spec) return bin;
  if (tx === -1 && tz === 2) return bin.subarray(16, spec.base);
  const old = Buffer.from(bin.subarray(0, spec.base));
  old.writeUInt16LE(spec.version, 4);
  return old;
}

it.each([
  [-4, -1, 'a822ecfd17523b46d9dc73631b04a803b3d3f1c6504d0a777ecd6f5cd27af940'],
  [-1, 2, '6c19157db04ecb64f905f0381ca28c814ac0d50fbf1b2649d0d5acaae63b3fbd'],
  [0, 1, '97e88fb1e178bdd1e1c883a6a661721078fe12a8cae60e3568f5301f082dd585'],
  [0, 2, 'fda303cbab3e7a257f9d39e785583d537b733aafadac689302e4822e548af0f2'],
])('D97 %i/%i obnoví základ, zkontroluje pořadí a odmítne poškozené bloky', (tx, tz, hash) => {
  const prior = beforeD97(tx, tz);
  expect(sha(prior)).toBe(hash);
  const bytes = beforeD98(tx, tz);
  expect(bytes.readUInt16LE(4)).toBe(8);
  const decode = b => decodeIprTile(Uint8Array.from(b).buffer, tx, tz);
  const old = decode(prior), current = decode(bytes);
  const specs = paired.filter(r => r.tx === tx && r.tz === tz);
  expect([...current.keys()]).toEqual([...old.keys(), ...specs.map(r => r.slot)]);
  for (const [k, faces] of old) expect(current.get(k)).toEqual(faces);
  let start = specs[0].base;
  for (const { vertices, faces } of specs) {
    const flags = start + 10 + vertices * 10;
    for (const i of [4, 6, 8, 10, 12, start, start+2, start+4, start+6, start+7, start+8, start+9,
      start+13, flags, flags+faces]) {
      const bad = Buffer.from(bytes);
      bad[i] ^= 128;
      expect(() => decode(bad)).toThrow();
    }
    expect(() => decode(bytes.subarray(0, start))).toThrow();
    start = flags + 4 * faces;
  }
  expect(start).toBe(bytes.length);
  expect(() => decode(bytes.subarray(0, -1))).toThrow();
  expect(() => decode(Buffer.concat([bytes, Buffer.alloc(1)]))).toThrow();
});

function beforeD95(tx, tz) {
  const bin = beforeD97(tx, tz);
  const spec = eaves.find(r => r.tx === tx && r.tz === tz);
  if (!spec) return bin;
  const old = Buffer.from(bin.subarray(0, spec.base));
  old.writeUInt16LE(spec.version, 4);
  return old;
}

it.each([
  [0, 1, 1234, '84c098c9b4ee00f20cb7c60e23a9abe68be6f217fb019e0a6a93162e78d04459'],
  [1, -1, 2393, 'f11e73fed7e4289888f9d99bbf1cef11aaefa359fcd2b9914ac64ade547832bb'],
  [0, 0, 2517, '64bd44ca0f45264119095a4b1fc7a727694070b63a50734d7d68e9399eaef6c2'],
])('D95 %i/%i obnoví předchozí BIN a odmítne neúplný i cizí blok', (tx, tz, slot, hash) => {
  const prior = beforeD95(tx, tz);
  expect(sha(prior)).toBe(hash);
  const bytes = beforeD97(tx, tz);
  expect(bytes.readUInt16LE(4)).toBe(7);
  const decode = b => decodeIprTile(Uint8Array.from(b).buffer, tx, tz);
  const old = decode(prior), current = decode(bytes);
  expect([...current.keys()]).toEqual([...old.keys(), slot]);
  for (const [k, faces] of old) expect(current.get(k)).toEqual(faces);
  const start = prior.length;
  const flags = start + 10 + bytes[start + 6] * 10;
  for (const i of [4, 6, 8, 10, 12, start, start+2, start+4, start+6, start+7, start+8, start+9,
    start+13, flags, flags+bytes[start+7]]) {
    const bad = Buffer.from(bytes);
    bad[i] ^= 128;
    expect(() => decode(bad)).toThrow();
  }
  expect(() => decode(bytes.subarray(0, start))).toThrow();
  expect(() => decode(bytes.subarray(0, -1))).toThrow();
  expect(() => decode(Buffer.concat([bytes, Buffer.alloc(1)]))).toThrow();
});

function beforeD94(tx, tz) {
  const bin = beforeD95(tx, tz);
  if (tx === -2 && tz === -1) {
    const prior = Buffer.from(bin.subarray(0, 11596));
    prior.writeUInt16LE(bin.readUInt16LE(10) - 1, 10);
    expect(sha(prior)).toBe('cef9c43b5b4e4161308f5ac66b1ddd89d6a2199e90a8ebd1a43a8b412a3be76e');
    return prior;
  }
  const specs = crossings.filter(c => c.tx === tx && c.tz === tz);
  if (!specs.length) return bin;
  const end = bin.length - specs.reduce((n, c) => n + 10 + c.vertices * 10 + c.faces * 4, 0);
  const old = Buffer.from(bin.subarray(0, end));
  if (tx === 0 && tz === 2) return old.subarray(16);
  old.writeUInt16LE(3, 4);
  return old;
}

it.each([
  [-4, -1, 20890, '096a8f2b44ece709f50153866ed5b6bc1aae35645f68ab278148f6467a0e81e8'],
  [-3, -1, 19101, 'dec84dc05568777a31fef7c2e3f98e7dc9edfed89a664955771ea85a1ff38381'],
  [-3, 0, 23357, 'a8df088aa43bb45f1a0fab0074e7cd34506c70e978e0951d3bc30e24e0bea933'],
  [0, 1, 22515, 'd31c360e42fd55c43c6be232703ac36d61851393257d7659e6d3597ce7baac63'],
  [0, 2, 15108, '817633a6c5c66d6ea0d4440d81cadd7317757c7d1770bd67ba9174b9555ab1d0'],
  [1, -1, 26024, '7fdc2a290ed62c8b393311f7865bd1c6a623eeecc1638777dfe96d9417956c8b'],
  [1, 0, 20199, '7f411fa5de84d74ff6c90fe962add0017489c145adb48c2c6d246583dc4543fa'],
])('D94 %i/%i obnoví původní BIN včetně příloh a odmítne neúplný či cizí přesah', (tx, tz, size, hash) => {
  const bin = beforeD95(tx, tz);
  expect(bin.readUInt16LE(4)).toBe(6);
  const old = beforeD94(tx, tz);
  expect(old.length).toBe(size);
  expect(sha(old)).toBe(hash);
  const unpack = data => decodeIprTile(Uint8Array.from(data).buffer, tx, tz);
  const prior = unpack(old), current = unpack(bin);
  for (const [slot, faces] of prior) expect(current.get(slot)).toEqual(faces);
  const specs = crossings.filter(c => c.tx === tx && c.tz === tz);
  expect([...current.keys()]).toEqual([...prior.keys(), ...specs.map(c => c.slot)]);
  expect(() => unpack(bin.subarray(0, -1))).toThrow();
  expect(() => unpack(Buffer.concat([bin, Buffer.alloc(1)]))).toThrow();
  expect(() => decodeIprTile(Uint8Array.from(bin).buffer, tz, tx + 1)).toThrow();
  const offsets = [4, 6, 8, 10, 12];
  let at = size + (tx === 0 && tz === 2 ? 16 : 0);
  for (const c of specs) {
    expect(bin.readUInt16LE(at)).toBe(c.slot);
    const flags = at + 10 + c.vertices * 10;
    offsets.push(at, at + 2, at + 4, at + 6, at + 7, at + 8, at + 13, flags, flags + c.faces);
    at = flags + 4 * c.faces;
  }
  expect(at).toBe(bin.length);
  for (const offset of offsets) {
    const bad = Buffer.from(bin);
    bad[offset] ^= 128;
    expect(() => unpack(bad), 'offset ' + offset).toThrow();
  }
});

// D93 přidává místní záznamy až za poslední starší líc, včetně
// samostatné střešní přílohy v Těšnově. U prvního IPRP zbude jeho základ.
function beforeD93(tx, tz) {
  const bin = beforeD94(tx, tz);
  const added = preciseSlots.filter(p => p.d93 && p.tx === tx && p.tz === tz);
  if (!added.length) return bin;
  const end = bin.length - added.reduce((n, p) => n + 6 + 10 * p.vertices + 7 * p.triangles, 0);
  const old = Buffer.from(bin.subarray(0, end));
  const count = old.readUInt16LE(10) - added.length;
  if (!count) return old.subarray(16);
  old.writeUInt16LE(count, 10);
  return old;
}

it.each([
  [-4, -1, 17393, '764abbfa4bd27a8a7ef0949be1433676f31147f170a5101020aea43240676a3b'],
  [-2, -1, 11148, '66956f8579bf298b3f26163dfa4ac47789b2df69b41ecccb0570856aafc4c879'],
  [0, 0, 23665, 'ce99e382328fda032fb638314adafddeeb19e5bb2ba89595071181490dd055fc'],
  [1, -1, 24420, 'e13ee3391f6df5e443b0a7760c653b7298bec488b765b262b417510a6b9c00fa'],
  [1, 0, 19533, 'fc45b81d5295353b52e4c5fc1513b325c3fa30a0d27e841bc0c2b65fac9ce9d7'],
  [1, 1, 17451, '6e95229485e7044f313547e9f7c46411d4f82437f3bd63d3f626f962578d5916'],
  [2, -2, 1644, '7931200956792f6735d0981e7b82547d0d5a62ab5d21c62e500684ea5670dcfb'],
  [2, 0, 3449, 'd22976c143bb616ace18988cb2124d09d9c0f33dcacc3aeb2f873e7311f3d72f'],
])('D93 %i/%i zachová celý BIN D92 a odmítne záměnu přidaných střech', (tx, tz, size, hash) => {
  const bin = beforeD94(tx, tz);
  const previous = beforeD93(tx, tz);
  expect(previous.length).toBe(size);
  expect(sha(previous)).toBe(hash);
  const unpack = data => decodeIprTile(Uint8Array.from(data).buffer, tx, tz);
  const prior = unpack(previous), current = unpack(bin);
  const added = preciseSlots.filter(p => p.d93 && p.tx === tx && p.tz === tz);
  expect([...current.keys()]).toEqual([...prior.keys(), ...added.map(p => p.slot)]);
  for (const [slot, faces] of prior) expect(current.get(slot)).toEqual(faces);
  let at = previous.readUInt32BE(0) === PRECISE_MAGIC ? size : size + 16;
  for (const p of added) {
    expect(bin.readUInt16LE(at)).toBe(p.slot);
    for (const offset of [at, at + 2, at + 4, at + 6 + p.vertices * 10 + 1]) {
      const bad = Buffer.from(bin);
      bad[offset] ^= 128;
      expect(() => unpack(bad)).toThrow();
    }
    at += 6 + p.vertices * 10 + p.triangles * 7;
  }
  expect(at).toBe(bin.length);
  expect(() => unpack(bin.subarray(0, -1))).toThrow();
});

function beforeD92(tx, tz) {
  const bin = beforeD93(tx, tz);
  const added = preciseSlots.filter(p => p.d92 && p.tx === tx && p.tz === tz);
  if (!added.length) return bin;
  const end = bin.length - added.reduce((n, p) => n + 6 + 10 * p.vertices + 7 * p.triangles, 0);
  const old = Buffer.from(bin.subarray(0, end));
  old.writeUInt16LE(old.readUInt16LE(10) - added.length, 10);
  if (!(tx === 1 && tz === -1) && !(tx === 0 && tz === 1)) return old;
  const start = tx === 0 ? 32 : 16, size = old.readUInt32LE(start - 4);
  const local = Buffer.from(expandIprBlock(new DataView(old.buffer, old.byteOffset + start, size)).buffer);
  old.writeUInt32LE(old.readUInt32LE(12) + local.length - size, 12);
  if (start === 32) old.writeUInt32LE(local.length, 28);
  return Buffer.concat([old.subarray(0, start), local, old.subarray(start + size)]);
}

it.each([
  [-4, -1, 16294, '9a07f3f4dad553e4b4ec018a64affbcaf1f571f5ebbb48643bce852dbfcecd9d'],
  [0, 1, 24457, '167986e59f0a4d464ae77cbf9ce8b1a08fc18d116fa03f2ea9d79955ca35d07d'],
  [1, -1, 26826, 'd8732a766f941849c9608ae16fb8358e743dee1d71bc9250af88633aab745744'],
  [1, 0, 17036, 'b3cbecae94d5f184032058c56fbae99d78669e9a91be1c5a79f80667b43de023'],
])('D92 %i/%i obnoví původní BIN včetně příloh a odmítne cizí či poškozený blok', (tx, tz, length, digest) => {
  const prior = beforeD92(tx, tz);
  expect(prior.length).toBe(length);
  expect(sha(prior)).toBe(digest);
  const bin = beforeD93(tx, tz);
  const unpack = data => decodeIprTile(Uint8Array.from(data).buffer, tx, tz);
  const previous = unpack(prior), current = unpack(bin);
  for (const [slot, faces] of previous) expect(current.get(slot)).toEqual(faces);
  const added = preciseSlots.filter(p => p.d92 && p.tx === tx && p.tz === tz);
  expect(current.size).toBe(previous.size + added.length);
  const at = length - prior.readUInt32LE(12) + bin.readUInt32LE(12);
  expect(bin.readUInt16LE(at)).toBe(added[0].slot);
  for (const offset of [4, 6, 8, 10, 12, 16, at, at + 2, at + 4, ...(tx === 0 ? [28, 32] : [])]) {
    const broken = Buffer.from(bin);
    broken[offset] ^= 128;
    expect(() => unpack(broken)).toThrow();
  }
  expect(() => unpack(bin.subarray(0, at))).toThrow();
  expect(() => unpack(bin.subarray(0, -1))).toThrow();
});

// D91 přidává pouze příponu IPRP v3. Starší IPRP obnovíme změnou
// počtu položek, u prvního přesného domu vyjmeme celý původní blok.
function beforeD91(tx, tz) {
  const bin = beforeD92(tx, tz);
  const added = preciseSlots.filter(p => p.d91 && p.tx === tx && p.tz === tz);
  const old = bin.readUInt16LE(10) - added.length;
  const end = bin.length - added.reduce((n, p) => n + 6 + 10 * p.vertices + 7 * p.triangles, 0);
  if (!old) return bin.subarray(16, end);
  const result = Buffer.from(bin.subarray(0, end));
  result.writeUInt16LE(old, 10);
  return result;
}

it.each([
  [-2, -1, 10477, 'c3058f1c524338219ce50171c0a23931982d47bbe448129f6321b3283c112a46'],
  [-2, 0, 14882, 'c5b7ec190c39044a0882a5afeb4e96ab5585a417d93e9edcf7497b4b6df6db68'],
  [-3, 0, 23096, 'da0580e27d74514cd134ac7d88fc5aec8b8173b60cd0c044a0deee69d41e1218'],
  [-4, -1, 15270, 'ab5baf8ab2427b53b94ca3ff62dff60b93be00b5f32817b428dd194512de23d7'],
  [0, 0, 22062, '0163b1d358ba2484203cf7fc6f579b5205b43afb88927e44a34cfa1e963875f7'],
  [0, 1, 23362, '9544057420552843a14fb5d191751201e2c6326e86a75ab04b9ad0c2ff87113a'],
  [1, -1, 24726, 'eb30f0621ec5c8398aaf7a0e31662631e2a760489f67a1fa92b6cb66d8394537'],
  [1, 0, 12524, '67018349be013e5d090a648954e2a051a83f728b5bbaa606b19d7de8c2e2be2b'],
  [1, 1, 16587, '6067f5dbc551a25ef97623c20ca78b582850ab1fd4f8545be0177372b245ead6'],
])('D91 %i/%i zachová celý BIN D90 a odmítne neúplné a cizí záznamy', (tx, tz, length, digest) => {
  const bin = beforeD92(tx, tz);
  const unpack = data => decodeIprTile(Uint8Array.from(data).buffer, tx, tz);
  const old = beforeD91(tx, tz);
  expect(old.length).toBe(length);
  expect(sha(old)).toBe(digest);
  const previous = unpack(old), current = unpack(bin);
  for (const [slot, faces] of previous) expect(current.get(slot)).toEqual(faces);
  const added = preciseSlots.filter(p => p.d91 && p.tx === tx && p.tz === tz);
  expect(current.size).toBe(previous.size + added.length);
  const at = old.readUInt32BE(0) === PRECISE_MAGIC ? length : length + 16;
  expect(bin.readUInt16LE(at)).toBe(added[0].slot);
  const wrong = Buffer.from(bin);
  wrong.writeUInt16LE(previous.keys().next().value, at);
  expect(() => unpack(wrong)).toThrow();
  expect(() => unpack(bin.subarray(0, -1))).toThrow();
  expect(() => unpack(bin.subarray(0, at))).toThrow();
});

it('Bolzanova: kompletní v1 včetně přesahu, vazby a opakované zabalení bez archivů', () => {
  const bytes = precise;
  expect(bytes.readUInt32BE(0)).toBe(PRECISE_MAGIC);
  const old = decode(bytes.subarray(16, at));
  expect(sha(JSON.stringify([...old].filter(([s]) => s <= 2693))))
    .toBe('75d9f98aae7a3498d9c6650092808453dcf1a7d385c76b411b0a892933acc58c');
  for (const [s, f] of old) expect(groups.get(s)).toEqual(f);
  const approved = new Map(batch.buildings.map(b => [b.slot, b.id]));
  expect(bindIprBuildingTile(groups, approved, batch.buildings).get(id)).toBe(faces);
  const objects = [...decode(bytes)].map(([slot, faces]) => ({ slot, faces }));
  const borders = new Map(proofs.map(p => {
    const o = objects.find(o => o.slot === p.slot);
    o.id = p.ipr;
    return [p.slot, { ...p, input: sha(JSON.stringify(o.faces)) }];
  }));
  const pack = () => encodeTiles(objects, { borders, compactAbove: 16384 });
  const tiles = pack();
  expect(tiles).toHaveLength(1);
  expect(tiles[0].bytes.equals(bytes)).toBe(true);
  objects.reverse();
  expect(pack()).toEqual(tiles);
  const o = objects.find(o => o.slot === slot);
  o.faces = o.faces.slice(1);
  expect(pack).toThrow(/IPRP/);
});

it('IPRP odmítne celý soubor při záměně či opakování části, chybě délky, počtu, slotu, bodu nebo indexu', () => {
  const bytes = precise;
  const change = (offset, value, size = 2) => {
    const b = Buffer.from(bytes);
    b.writeUIntLE(value, offset, size);
    return b;
  };
  const pts = at + 6, tri = pts + 10 * 77;
  const duplicate = Buffer.concat([bytes, bytes.subarray(at)]);
  duplicate.writeUInt16LE(2, 10);
  const repeated = Buffer.from(bytes);
  repeated.copy(repeated, tri + 7, tri, tri + 7);
  for (const bad of [
    bytes.subarray(0, -1), bytes.subarray(0, at), Buffer.concat([bytes, Buffer.alloc(1)]), duplicate, repeated,
    change(4, 1), change(4, 2), change(6, 1), change(8, 1), change(10, 0), change(10, 129), change(12, at - 17, 4),
    change(12, bytes.length, 4), change(16, bytes.readUInt32LE(0), 4), change(20, 2), change(22, 1),
    change(16 + 16 + 12, slot), change(at, slot - 1), change(at, slot + 1), change(at + 2, 76), change(at + 4, 102),
    change(pts, 50000001, 4), change(pts + 6, 0xffffffff, 4), change(tri, 77), change(tri + 6, 3, 1),
  ]) expect(() => decode(bad), 'byte ' + bad.findIndex((v, i) => v !== bytes[i])).toThrow();
});

const f32 = p => p.map(Math.fround);
const key = t => t.map(p => p.join()).sort().join(';');

// PolygonZ 69552: od hrany AB musí být uzel U desek 22342/22343/22357
// na opačné straně než třetí vrchol C. Na milimetrech by se strana změnila.
function checkSide(input, surface, convert = p => p) {
  const [c, a, b] = input[34].points.map(convert);
  const u = convert(input[5].points[1]);
  const side = p => cross([a, b, p])[1];
  expect(side(c)).toBeLessThan(0);
  expect(side(u)).toBeGreaterThan(0);
  const triangles = new Set(surface.map(key));
  expect(triangles.has(key([c, a, b]))).toBe(true);
  expect(surface.flat().some(p => p.join() === u.join())).toBe(true);
  return triangles.has(key([a, b, u]));
}

function checkRoof(input) {
  const skin = input.filter(f => f.kind === 1).map(f => f.points);
  expect(input[6].points[2]).toEqual(input[5].points[1]);
  expect(input[30].points[1]).toEqual(input[5].points[1]);
  expect(coverage(skin).overlap).toBeLessThan(1e-8);
  expect(skin.every(t => cross(t)[1] < 0 && cross(t.map(f32))[1] < 0)).toBe(true);
  checkSide(input, skin);
  checkSide(input, skin.map(t => t.map(f32)), f32);
  const roof = fitIprRoof(rec, input, base);
  const placed = { rec, base, top: Math.max(...levels) + rec.h, iprRoof: roof };
  const b = lod.buildings.find(b => b.id === id);
  const near = buildTileGeometry([placed], () => false);
  const far = buildLodGeometry([{ b, base, tx: 2, tz: 0 }], height, true, new Map([[id, placed]]));
  for (const [surface, mesh] of [[roof.near, near], [roof.far, far]]) {
    const { gap, outside, overlap } = coverage(surface, [[[...ring, ring[0]]]]);
    expect(gap + outside + overlap).toBeLessThan(1e-8);
    expect(checkSide(input, surface)).toBe(true);
    expect(mesh.position).toBeInstanceOf(Float32Array);
    // Stejně jako ipr-gables: krytina před detaily. Úzká deska v detailech
    // může mít stejné tři body jako výplň, ale opačné pořadí indexů.
    const all = surface === roof.near ? [...surface, ...roof.details] : surface;
    const start = mesh.index.length - all.length * 3;
    const gpu = all.map((_, i) => Array.from(mesh.index.subarray(start + 3 * i, start + 3 * i + 3),
      v => Array.from(mesh.position.subarray(3 * v, 3 * v + 3))));
    expect(gpu).toEqual(all.map(t => t.map(f32)));
    const cover = gpu.slice(0, surface.length);
    expect(cover.every(t => cross(t)[1] > 0)).toBe(true);
    expect(checkSide(input, cover, f32)).toBe(true);
  }
}

it('69552 a dolní uzel: beze změny strany po dekódování, osazení i v indexech obou LOD', () => {
  expect(sha(JSON.stringify(faces))).toBe('baf484217dc24c62e749ee1d932b1c7b261411ebf50c9c8f58a6639e76fa3b09');
  checkRoof(faces);
});

it('Josefov: XZ zachová líce i po převodu do Float32 a osazení v obou LOD', () => {
  const tile = 't_-1_-1.bin';
  const measured = decodeIprTile(Uint8Array.from(read('ipr-3d/' + tile)).buffer, -1, -1);
  const { buildings } = decodeTile(read('world/' + tile));
  for (const [slot, id] of [[195, 30825571], [196, 391350161], [199, 141898351], [200, 37086998]]) {
    const input = measured.get(slot);
    const skin = input.filter(f => f.kind === 1).map(f => f.points);
    expect(coverage(skin).overlap).toBeLessThan(1e-8);
    expect(skin.every(t => cross(t)[1] < 0 && cross(t.map(f32))[1] < 0)).toBe(true);
    const rec = buildings.find(b => b.id === id);
    const levels = Array.from({ length: rec.p.length / 2 }, (_, i) => height(rec.p[2 * i], rec.p[2 * i + 1]));
    const roof = fitIprRoof(rec, input, Math.min(...levels));
    if (slot === 200) {
      // Při zaokrouhlení Y vznikal na desce 36722 osmý stupeň s obrácenou normálou. Od D193 ho
      // u stěny OSM odstraní osazení štítu (seatGables), vydaný vstup má dál sedm stupňů.
      const decimetres = input.map(({ kind, points }) => ({ kind,
        points: points.map(([x, y, z]) => [x, Math.round(y * 10) / 10, z]) }));
      const rounded = fitIprRoof(rec, decimetres, Math.min(...levels));
      for (const rs of [rounded.risers, rounded.farRisers]) expect(rs).toHaveLength(7);
      for (const rs of [roof.risers, roof.farRisers]) expect(rs).toHaveLength(7);
      for (const joins of [roof.joins, roof.farJoins]) {
        expect(joins.length).toBeGreaterThan(0);
        for (const { b } of joins) expect(joins.some(({ a }) =>
          Math.fround(a[0]) === Math.fround(b[0]) && Math.fround(a[2]) === Math.fround(b[2]))).toBe(true);
      }
    }
    for (const lod of [roof.near, roof.far]) {
      expect(lod.length).toBeGreaterThan(0);
      expect(lod.every(t => cross(t)[1] > 0 && cross(t.map(f32))[1] > 0)).toBe(true);
    }
  }
});

it('U Dorflerů zachová úzkou desku 8271 i krytí obou LOD nad původním IPRB', () => {
  const bin = beforeD106(read('ipr-3d/t_0_0.bin'));
  const unpack = bytes => decodeIprTile(Uint8Array.from(bytes).buffer, 0, 0);
  const end = 16 + bin.readUInt32LE(12);
  const input = unpack(bin).get(2514);
  expect(sha(JSON.stringify(input))).toBe('f1a96a684c9733e3248a38d3e1f25661638e9cccba6a321f79749aa4589585cd');
  const skin = input.filter(f => f.kind === 1).map(f => f.points);
  expect(coverage(skin).overlap).toBeLessThan(1e-8);
  expect(skin.every(t => cross(t)[1] < 0 && cross(t.map(f32))[1] < 0)).toBe(true);
  const dm = skin.map(t => t.map(p => p.map(v => Math.round(v * 10) / 10)));
  expect(dm.filter(t => cross(t)[1] >= 0 || cross(t.map(f32))[1] >= 0)).toHaveLength(1);
  expect(coverage(dm).overlap).toBeCloseTo(0.10, 8);
  const house = decodeTile(read('world/t_0_0.bin')).buildings.find(b => b.id === 173673188);
  const p = Array.from({ length: house.p.length / 2 }, (_, i) => [house.p[i * 2], house.p[i * 2 + 1]]);
  const roof = fitIprRoof(house, input, Math.min(...p.map(([x, z]) => height(x, z))));
  expect(roof.eave).toBeCloseTo(33.59991, 5);
  for (const surface of [roof.near, roof.far]) {
    const { gap, outside, overlap } = coverage(surface, [[[...p, p[0]]]]);
    expect(gap + outside + overlap).toBeLessThan(1e-8);
    expect(surface.every(t => cross(t)[1] > 0 && cross(t.map(f32))[1] > 0)).toBe(true);
  }
  const swapped = Buffer.from(bin);
  swapped.writeUInt16LE(2513, end);
  expect(() => unpack(swapped)).toThrow(/IPRP/);
});

it('Břetislavova zachová původní IPR3 a úzké desky na obou vzdálenostech', () => {
  const bin = beforeD91(-4, -1);
  const unpack = bytes => decodeIprTile(Uint8Array.from(bytes).buffer, -4, -1);
  const end = 16 + bin.readUInt32LE(12), original = bin.subarray(16, end);
  // D90 připojuje tři záznamy za všech 52 původních místních střech.
  const prior = Buffer.from(original.subarray(0, 13643));
  expect(original.readUInt16LE(10)).toBe(55);
  prior.writeUInt16LE(52, 10);
  expect(sha(prior)).toBe('03b60c7222e8578c2de64b5e02a42616ca44c89c8a4b5d5822761d26dff65598');
  const d69 = Buffer.concat([bin.subarray(0, 16), prior, bin.subarray(end)]);
  d69.writeUInt32LE(prior.length, 12);
  expect(sha(d69)).toBe('ae03cee6d66f29cd8cc9237c745537c6d05ae706ccaed1c8bcb05ffb7035133a');
  const current = unpack(bin);
  expect([...unpack(d69).keys()]).toEqual([...unpack(prior).keys(), 4526]);
  expect([...current.keys()]).toEqual([...unpack(d69).keys(), 4527, 4528, 4529]);
  const input = current.get(4526);
  expect(sha(JSON.stringify(input))).toBe('7bcc2b404bbe3d2dfcf82a9250805c230f6108a3ce1f512f46ed5681d0a3837a');
  const skin = input.filter(f => f.kind === 1).map(f => f.points);
  expect(skin.every(t => cross(t)[1] < 0 && cross(t.map(f32))[1] < 0)).toBe(true);
  const dm = skin.map(t => t.map(p => p.map(v => Math.round(v * 10) / 10)));
  expect(dm.filter(t => cross(t)[1] >= 0 || cross(t.map(f32))[1] >= 0)).toHaveLength(3);
  expect(coverage(dm).overlap).toBeCloseTo(0.28, 8);
  const house = decodeTile(read('world/t_-4_-1.bin')).buildings.find(b => b.id === 31616970);
  const p = Array.from({ length: house.p.length / 2 }, (_, i) => [house.p[i * 2], house.p[i * 2 + 1]]);
  const roof = fitIprRoof(house, input, Math.min(...p.map(([x, z]) => height(x, z))));
  expect(roof.eave).toBeCloseTo(33.4, 6);
  for (const surface of [roof.near, roof.far]) {
    const { gap, outside, overlap } = coverage(surface, [[[...p, p[0]]]]);
    expect(gap + outside + overlap).toBeLessThan(1e-8);
    expect(surface.every(t => cross(t)[1] > 0 && cross(t.map(f32))[1] > 0)).toBe(true);
  }
  const swapped = Buffer.from(bin);
  swapped.writeUInt16LE(4525, end);
  expect(() => unpack(swapped)).toThrow(/IPRP/);
});

const nerudova = 't_-3_-1.bin';
const decodeNerudova = b => decodeIprTile(Uint8Array.from(b).buffer, -3, -1);

it('Nerudova: zachová IPRB, úzké desky 54013 a 54017 i otevřený dvůr v obou LOD', () => {
  const bin = beforeD94(-3, -1);
  const end = 16 + bin.readUInt32LE(12);
  const extended = bin.subarray(16, end);
  expect(sha(extended)).toBe('5ad21c15c0aa60b82c760cc475f18aca2160d4f953b60542ef78ee08130223b3');
  // D50 připojila poslední místní záznam IPR3, před pokračováními IPRB.
  const limit = 16 + extended.readUInt32LE(12);
  const count = extended.readUInt16LE(26);
  expect(count).toBe(67);
  let at = 28;
  for (let i = 0; i < count - 1; i++) {
    at += 6 + 6 * extended.readUInt16LE(at + 2) + 7 * extended.readUInt16LE(at + 4);
  }
  expect(extended.readUInt16LE(at)).toBe(3904);
  expect(at + 6 + 6 * extended.readUInt16LE(at + 2) + 7 * extended.readUInt16LE(at + 4)).toBe(limit);
  const original = Buffer.concat([extended.subarray(0, at), extended.subarray(limit)]);
  original.writeUInt16LE(count - 1, 26);
  original.writeUInt32LE(at - 16, 12);
  const d46 = Buffer.concat([bin.subarray(0, 16), original, bin.subarray(end)]);
  d46.writeUInt32LE(original.length, 12);
  expect(sha(d46)).toBe('996d4ac6d72393dfcd1c88d49a434565641a1e07ac641671570104d8d2c7a350');
  expect(sha(original)).toBe('19d6c78fbd48c19568cea6b5fa5e212125a77e6743806615a1bc706c19440f42');
  const current = decodeNerudova(bin);
  expect(current.size).toBe(68);
  expect(decodeNerudova(d46).size).toBe(67);
  expect(sha(JSON.stringify(current.get(3904)))).toBe('88c4846e7232405c0f2a6d310448ec66cd8faf8d9f87e080686ec9e92dd21a1c');
  for (const [slot, old] of decodeNerudova(original)) expect(current.get(slot)).toEqual(old);
  const input = current.get(3903);
  expect(sha(JSON.stringify(input))).toBe('2c704c5e5b9bd02697c50a512823ce06d396587a5816213f28cabb2c143135be');
  for (const index of [15, 32]) {
    const { points } = input[index];
    expect(new Set(points.map(([x, , z]) => [Math.round(x * 10), Math.round(z * 10)].join())).size).toBe(2);
  }
  const skin = input.filter(f => f.kind === 1).map(f => f.points);
  expect(skin.every(t => cross(t)[1] < 0 && cross(t.map(f32))[1] < 0)).toBe(true);
  const house = decodeTile(read('world/' + nerudova)).buildings.find(b => b.id === 73476);
  expect(house.holes).toHaveLength(1);
  const outline = [house.p, ...house.holes].map(p => {
    const ring = Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
    return [...ring, ring[0]];
  });
  const roof = fitIprRoof(house, input, Math.min(...outline[0].map(([x, z]) => height(x, z))));
  for (const surface of [roof.near, roof.far]) {
    const { gap, outside, overlap } = coverage(surface, [outline]);
    expect(gap + outside + overlap).toBeLessThan(1e-8);
    expect(surface.every(t => cross(t)[1] > 0 && cross(t.map(f32))[1] > 0)).toBe(true);
  }
  const swapped = Buffer.from(bin);
  swapped.writeUInt16LE(3902, end);
  expect(() => decodeNerudova(swapped)).toThrow();
  expect(() => nerudovaCut(input)).toThrow();
});

it('Václavské náměstí zachová původní IPRP a uzavře oba LOD včetně úzké desky', () => {
  const bin = beforeD91(0, 1);
  const end = bin.length - (6 + 21 * 10 + 24 * 7);
  expect(bin.readUInt16LE(end)).toBe(1226);
  const old = Buffer.from(bin.subarray(0, end));
  old.writeUInt16LE(2, 10);
  expect(sha(old)).toBe('4d09e10d12af3a2e52597cc581821f63375c0ab1faa2b01deef1d7b3e2e62558');
  const unpack = data => decodeIprTile(Uint8Array.from(data).buffer, 0, 1);
  const input = unpack(bin).get(1226);
  expect(input.every(f => f.kind !== 1 || cross(f.points)[1] < 0 && cross(f.points.map(f32))[1] < 0)).toBe(true);
  const house = decodeTile(read('world/t_0_1.bin')).buildings.find(b => b.id === 30249560);
  const { p } = house;
  const ring = Array.from({ length: p.length / 2 + 1 }, (_, i) => [p[2*i % p.length], p[(2*i+1) % p.length]]);
  const roof = fitIprRoof(house, input, Math.min(...ring.map(([x,z]) => height(x,z))));
  for (const surface of [roof.near, roof.far]) {
    const { gap, outside, overlap } = coverage(surface, [[ring]]);
    expect(gap + outside + overlap).toBeLessThan(1e-8);
    expect(surface.every(t => cross(t)[1] > 0 && cross(t.map(f32))[1] > 0)).toBe(true);
  }
  const swapped = Buffer.from(bin);
  swapped.writeUInt16LE(1225, end);
  expect(() => unpack(swapped)).toThrow();
  expect(() => unpack(bin.subarray(0, bin.length - 1))).toThrow();
});

it('Tržiště: zachová celý IPRB a tři úzké desky rozlišitelné jen přesnými XZ', () => {
  const bin = beforeD91(-3, 0);
  const unpack = data => decodeIprTile(Uint8Array.from(data).buffer, -3, 0);
  const end = 16 + bin.readUInt32LE(12);
  const prior = bin.subarray(16, end);
  expect(sha(prior)).toBe('fd3bfe0feddb0e1a6d895eafd8afbca50d2858cac3f018e9d534886a60125447');
  // D80 připojila k místnímu IPR3 jediný objekt před sedm pokračování.
  const localEnd = 16 + prior.readUInt32LE(12);
  const added = 6 + 29 * 6 + 38 * 7;
  expect(prior.readUInt16LE(localEnd - added)).toBe(4028);
  const old = Buffer.concat([prior.subarray(0, localEnd - added), prior.subarray(localEnd)]);
  old.writeUInt32LE(localEnd - 16 - added, 12);
  old.writeUInt16LE(62, 16 + 10);
  const d79 = Buffer.concat([bin.subarray(0, 16), old, bin.subarray(end)]);
  d79.writeUInt32LE(old.length, 12);
  expect(sha(d79)).toBe('167c4abf07d388f9cf156c1c5031cdc46d629297f46fc9c6b96b090b69cad0ea');
  expect(sha(old)).toBe('96dd9fd5190e3265fda83b60765f631647256960897d7c9b8249bc19aaa81b2d');
  const current = unpack(bin);
  expect(current.size).toBe(64);
  expect([...current].filter(([s]) => s !== 4027)).toEqual([...unpack(prior)]);
  expect([...current].slice(0, -1)).toEqual([...unpack(d79)]);
  const input = current.get(4027);
  expect(sha(JSON.stringify(input))).toBe('c8ed48cb1bc9761e7ae6658f51360f7321bc2dc6386754a674133cf1765da340');
  for (const index of [33, 37, 44]) {
    const { points } = input[index];
    expect(new Set(points.map(p => p.map(v => Math.round(v * 10)).join())).size).toBe(2);
  }
  const skin = input.filter(f => f.kind === 1).map(f => f.points);
  expect(skin).toHaveLength(53);
  expect(coverage(skin).overlap).toBeLessThan(1e-8);
  expect(skin.every(t => cross(t)[1] < 0 && cross(t.map(f32))[1] < 0)).toBe(true);
  const house = decodeTile(read('world/t_-3_0.bin')).buildings.find(b => b.id === 30286744);
  const ring = Array.from({ length: house.p.length / 2 }, (_, i) => [house.p[2*i], house.p[2*i+1]]);
  const roof = fitIprRoof(house, input, Math.min(...ring.map(([x, z]) => height(x, z))));
  for (const surface of [roof.near, roof.far]) {
    const { gap, outside, overlap } = coverage(surface, [[[...ring, ring[0]]]]);
    expect(gap + outside + overlap).toBeLessThan(1e-8);
    expect(surface.every(t => cross(t)[1] > 0 && cross(t.map(f32))[1] > 0)).toBe(true);
  }
  for (const offset of [6, 8, 12, 16, 20, end, end + 2, end + 4]) {
    const damaged = Buffer.from(bin);
    damaged[offset] ^= 1;
    expect(() => unpack(damaged)).toThrow();
  }
  expect(() => trzistePlateCuts(input)).toThrow();
});

it.each([[4340, 2850988], [4341, 30279219], [4343, 30824387]])('Rytířská %i: vydané plochy zachovají orientaci i krytí obou LOD', (slot, id) => {
  const tile = 't_-1_0.bin';
  const input = decodeIprTile(Uint8Array.from(read('ipr-3d/' + tile)).buffer, -1, 0).get(slot);
  const skin = input.filter(f => f.kind === 1).map(f => f.points);
  const dm = skin.map(t => t.map(p => p.map(v => Math.round(v * 10) / 10)));
  expect(dm.some(t => cross(t)[1] >= 0)).toBe(slot !== 4343);
  expect(coverage(skin).overlap).toBeLessThan(1e-8);
  expect(skin.every(t => cross(t)[1] < 0 && cross(t.map(f32))[1] < 0)).toBe(true);
  const b = decodeTile(read('world/' + tile)).buildings.find(b => b.id === id);
  const ring = p => Array.from({ length: p.length / 2 + 1 }, (_, i) => [p[2*i % p.length], p[(2*i+1) % p.length]]);
  const roof = fitIprRoof(b, input, Math.min(...ring(b.p).map(([x, z]) => height(x, z))));
  expect(b.holes?.length ?? 0).toBe(slot === 4340 ? 1 : 0);
  for (const surface of [roof.near, roof.far]) {
    const { gap, outside, overlap } = coverage(surface, [[b.p, ...(b.holes ?? [])].map(ring)]);
    expect(gap + outside + overlap).toBeLessThan(1e-8);
    expect(surface.every(t => cross(t)[1] > 0 && cross(t.map(f32))[1] > 0)).toBe(true);
  }
  if (slot === 4340) {
    // Na styku s 173673132 dříve chybělo 0,14 mm. Kontroluj i obvod dvora.
    const perimeter = [b.p, ...b.holes].map(ring).reduce((sum, loop) => sum +
      loop.slice(1).reduce((m, [x, z], i) => m + Math.hypot(x - loop[i][0], z - loop[i][1]), 0), 0);
    for (const joins of [roof.joins, roof.farJoins]) {
      expect(joins.reduce((m, { a, b }) => m + Math.hypot(a[0] - b[0], a[2] - b[2]), 0)).toBeCloseTo(perimeter, 8);
      for (const { b } of joins) expect(joins.some(({ a }) => Math.hypot(a[0] - b[0], a[2] - b[2]) < 1e-8)).toBe(true);
    }
  }
  expect(() => rytirskaPlateCuts(slot, input)).toThrow();
});

function streetPair(ids, quadrant, source) {
  const tile = 't_-1_0.bin';
  const roofs = decodeIprTile(Uint8Array.from(read('ipr-3d/' + tile)).buffer, -1, 0);
  if (source) roofs.set(4343, source);
  const { buildings } = decodeTile(read('world/' + tile));
  return ids.map(([slot, id]) => {
    const rec = buildings.find(b => b.id === id);
    const levels = Array.from({ length: rec.p.length / 2 }, (_, i) => height(rec.p[2*i], rec.p[2*i+1]));
    const base = Math.min(...levels);
    const info = { rec, base, top: Math.max(...levels) + rec.h, iprRoof: fitIprRoof(rec, roofs.get(slot), base) };
    const near = buildTileQuadrants([info], () => false, -250, 250)[quadrant];
    const far = buildLodGeometry([{ b: rec, base, tx: -1, tz: 0 }], undefined, true, new Map([[id, info]]));
    return { rec, meshes: [near, far] };
  });
}

it('čp. 526: vyšší soused kryje všechny tři společné hrany i při prolnutí', () => {
  const pair = streetPair([[4341, 30279219], [4228, 30279220]], 3);
  for (const lod0 of pair[0].meshes) for (const other of pair[1].meshes) {
    const edges = partyWalls([{ rec: pair[0].rec, lod0 }, { rec: pair[1].rec, lod0: other }]);
    expect(edges).toHaveLength(3);
    for (const edge of edges) {
      expect(edge.exact).toBe(true);
      expect(edge.lod0.length).toBeGreaterThan(0);
      expect(edge.lod0.every(s => s.state === 'krytý' || s.state === 'shoda')).toBe(true);
    }
  }
});

// Výplně štítů mají líc k nižšímu domu. Z druhé strany měříme
// tutéž plochu bez odmítání rubu. Každý průsečík musí ležet na styku.
function checkNarrowWall(source) {
  const pair = streetPair([[4343, 30824387], [4339, 30824386]], 0, source);
  for (const lod0 of pair[0].meshes) for (const other of pair[1].meshes) {
    const edges = partyWalls([{ rec: pair[0].rec, lod0 }, { rec: pair[1].rec, lod0: other }]);
    expect(edges).toHaveLength(2);
    const triangles = [];
    for (const { position, index } of [lod0, other]) {
      for (let i = 0; i < index.length; i += 3) {
        triangles.push([0, 1, 2].map(j => new Vector3().fromArray(position, 3 * index[i+j])));
      }
    }
    const hit = new Vector3();
    function probe(center, dir, front) {
      for (const side of [1, -1]) {
        const ray = new Ray(center.clone().addScaledVector(dir, -.5 * side), dir.clone().multiplyScalar(side));
        if (!triangles.some(([a, b, c]) => ray.intersectTriangle(a, b, c, front && side === 1, hit) &&
          hit.distanceTo(center) <= .001)) throw new Error('Mezera na styku ' + center.toArray() + ' směr ' + side);
      }
    }
    for (const edge of edges) {
      expect(edge.exact).toBe(true);
      const [x, z] = edge.towardB;
      let samples = 0;
      for (const { from, to, higher } of edge.lod0) {
        if (higher === null) continue;
        const dir = new Vector3(x, 0, z).multiplyScalar(higher === 1 ? 1 : -1);
        for (const t of [.01, .25, .5, .75, .99]) {
          const at = (a, i) => from[a][i] + t * (to[a][i] - from[a][i]);
          const lo = at('y', 0), hi = at('y', 1);
          for (let k = 0; k < 33; k++) {
            probe(new Vector3(at('xz', 0), lo + (hi - lo) * (k + .5) / 33, at('xz', 1)), dir, true);
            samples++;
          }
        }
      }
      expect(samples).toBeGreaterThan(0);
    }
    // Okolí původní mezery široké 49 µm po převodu do Float32.
    const normal = new Vector3(.99174284, 0, .12824254).normalize();
    for (const y of [20.5, 21, 21.5]) for (const um of [-100, -50, -30, -20, 0, 20, 30, 50, 100]) {
      const center = new Vector3(-300.29078536, y, 158.31540698);
      probe(center.addScaledVector(new Vector3(normal.z, 0, -normal.x), um * 1e-6), normal, false);
    }
  }
}

it('81778 a 30824386 mají obě hrany kryté v každé dvojici LOD', () => checkNarrowWall());

function checkRytirskaFans(objects, records, roofs) {
  const house = objects.find(o => o.slot === 4343);
  const rows = [...records].filter(r => r.id === 81778);
  const repair = (obj, input) => rytirskaFans([obj], input, terrain.waterLevelAsl)[0].faces;
  expect(() => repair(house, rows.slice(1))).toThrow();
  expect(() => repair(house, [...rows, rows[0]])).toThrow();
  expect(() => repair({ ...house, slot: 4342 }, rows)).toThrow();
  const moved = structuredClone(rows);
  moved[0].rings[0][0][2] += .01;
  expect(() => repair(house, moved)).toThrow();
  const fixed = repair(house, rows);
  expect(fixed.flatMap((f, i) => f === house.faces[i] ? [] : [i])).toEqual([5, 6, 7, 17, 18, 19]);
  expect(() => repair({ ...house, faces: fixed }, rows)).toThrow();
  const coords = fs => new Set(fs.flatMap(f => f.points.map(String)));
  expect(coords(fixed)).toEqual(coords(house.faces));
  const [tile] = encodeTiles([{ ...house, faces: fixed }]);
  expect(decodeIprTile(Uint8Array.from(tile.bytes).buffer, -1, 0).get(4343)).toEqual(roofs.get(4343));
  checkNarrowWall(fixed);
}

function checkRytirskaBorder(allSources, frogRecords, rytirska) {
  // U Zelené žáby: shodné obvodové body včetně kót, překrytí
  // triangulace uvnitř desky zmizí ještě před řezem v z = 0.
  const frog = allSources.find(o => o.slot === 4342);
  const record = [...frogRecords].find(r => r.id === 79941);
  const repair = (obj, rows) => rytirskaCut([obj], rows, terrain.waterLevelAsl)[0].faces;
  expect(() => repair(frog, [])).toThrow();
  expect(() => repair(frog, [record, record])).toThrow();
  expect(() => repair({ ...frog, slot: 198 }, [record])).toThrow();
  const fixed = repair(frog, [record]);
  expect(fixed.flatMap((f, i) => f === frog.faces[i] ? [] : [i])).toEqual([2, 3, 4]);
  expect(() => repair({ ...frog, faces: fixed }, [record])).toThrow();
  const coords = fs => new Set(fs.flatMap(f => f.points.map(String)));
  expect(coords(fixed)).toEqual(coords(frog.faces));
  const skin = fs => fs.filter(f => f.kind === 1).map(f => f.points);
  expect(coverage(skin(frog.faces)).overlap).toBeCloseTo(.00394270254, 9);
  const input = sha(JSON.stringify(fixed));
  const borders = new Map([[4342, { ipr: 79941, owner: 't_-1_0.bin', neighbour: 't_-1_-1.bin', input }]]);
  const [packed] = encodeTiles([{ ...frog, faces: fixed }], { borders });
  expect(decodeIprTile(Uint8Array.from(packed.bytes).buffer, -1, 0).get(4342)).toEqual(rytirska.get(4342));
}

function checkVaclavskePlate(allSources, streetRecords) {
  const square = allSources.find(o => o.slot === 1226).faces;
  const ringOf = record => {
    const row = streetRecords.get(record);
    expect(row.id).toBe(93596);
    expect(row.rings).toHaveLength(1);
    return row.rings[0].map(p => iprToLocal(p, terrain.waterLevelAsl));
  };
  const [a, b, c, d] = ringOf(81665);
  expect(square.slice(18, 20).map(f => f.points)).toEqual([[c, d, a], [a, c, b]]);
  expect(cross(square[19].points)[1]).toBeGreaterThan(0);
  const fixedSquare = vaclavskePlateCut(square);
  expect(fixedSquare.flatMap((f, i) => f === square[i] ? [] : [i])).toEqual([18, 19]);
  expect(fixedSquare.slice(18, 20).map(f => f.points)).toEqual([[a, b, d], [b, c, d]]);
  const changed = square.slice();
  changed[18] = square[19];
  expect(() => vaclavskePlateCut(changed)).toThrow(/Změněná střecha Václavského náměstí/);
  const thin = ringOf(19764);
  expect(new Set(square[13].points.map(String))).toEqual(new Set(thin.map(String)));
  expect(cross(thin.map(p => p.map(v => Math.round(v * 10))))[1]).toBe(0);
  const issued = decodeIprTile(Uint8Array.from(read('ipr-3d/t_0_1.bin')).buffer, 0, 1);
  expect(issued.get(1226)).toEqual(fixedSquare.map(({ kind, points }) => ({ kind, points: points.map(([x, y, z]) =>
    [Math.round(x * 1e5) / 1e5, Math.round(y * 10) / 10, 500 + Math.round((z - 500) * 1e5) / 1e5]) })));
}

if (process.env.IPR_PRECISE_RAW) describe('Archivní kontrola IPRP', () => {
  const dir = rawDirectory(process.env.IPR_PRECISE_RAW);
  // Stejně jako při převodu rozbalíme list jen jednou. Každé okno má
  // vlastní výřez, kontrolu souborů i soutěž o vazby.
  const archives = new Map(), streetRecords = new Map();
  function readWindow(path, stem, box) {
    if (!archives.has(path)) archives.set(path, openShapeArchive(path, stem));
    const records = archives.get(path)(box);
    // Některé výřezy čtou stejný záznam listu znovu.
    for (const r of records) if (r.sheet === 'Prah71' && [43631, 3198, 63444, 22589, 81665, 19764].includes(r.record)) {
      if (streetRecords.has(r.record)) expect(r).toEqual(streetRecords.get(r.record));
      streetRecords.set(r.record, r);
    }
    return records;
  }
  // Připravíme každé okno samostatně. V paměti zůstanou jen výsledky
  // soutěže a vybrané objekty. Kontrola všech otisků musí běžet nad celkem.
  const windows = new Map([[file, batch]]);
  const { batches } = batchCatalog();
  for (const { tx, tz } of [...preciseSlots, ...crossings, ...eaves, ...paired, ...meshes, ...additions, ...patches, ...localRoofs]) {
    const key = `t_${tx}_${tz}.bin`;
    if (!windows.has(key)) windows.set(key, batches.find(({ tile }) => tile[0] === tx && tile[1] === tz));
  }
  const inputs = {}, allSources = [], allRows = [];
  let sources;
  for (const [key, spec] of windows) {
    beforeAll(async () => {
      const { objects } = await readBuildingSheets(dir, spec, terrain.waterLevelAsl, readWindow);
      const { rows } = matchBuildingWindow('public/data/world', spec, objects, spec.buildings);
      const selected = acceptedObjects(rows, objects);
      if (key === file) sources = selected;
      allSources.push(...selected);
      allRows.push(...rows);
      inputs['world/' + key] = { sha256: sha(unpackWorldSync(read('world/' + key))) };
    });
  }

  it('ověří původní PolygonZ, společnou soutěž i přesný výstup včetně pokračování 2693', () => {
    verifyPreciseInputs(allSources, allRows, inputs);
    // Dekódujeme každý soubor jednou pro všechny jeho sloty. Zdrojovou
    // i vydanou geometrii osazujeme na stejných obrysech jako worker.
    const decoded = new Map();
    function fromTile(file, tx, tz) {
      if (!decoded.has(file)) decoded.set(file, {
        buildings: decodeTile(read('world/' + file)).buildings,
        roofs: decodeIprTile(Uint8Array.from(read('ipr-3d/' + roofFile(file))).buffer, tx, tz),
      });
      return decoded.get(file);
    }
    for (const { tx, tz, slot, units, heightScale = 10, mixed, rings, shell } of [...crossings, ...eaves, ...paired, ...meshes, ...additions, ...patches, ...localRoofs]) {
      const file = 't_' + tx + '_' + tz + '.bin';
      const object = allSources.find(o => o.slot === slot);
      const original = object.faces;
      const proof = crossingProofs.get(slot);
      const faces = shell ? shellFaces(object, shell) : rings ? ringPanels(object, mixed, proof?.partitions, proof?.cycles, proof?.junction)
        : localRoofs.some(r => r.slot === slot && r.stable) ? pairEdges(original, true, undefined, stablePanel)
        : localRoofs.some(r => r.slot === slot && r.contract) ? contractSurface(original, units, heightScale)
        : slot === 424 || slot === 1817 ? planeSurface(original, units, heightScale)
        : slot === 4542 || slot === 804 || localRoofs.some(r => r.slot === slot && r.fan) ? interiorFans(original, units)
        : slot === 653 ? alignedSurface(original, units, heightScale)
        : localRoofs.some(r => r.slot === slot && r.patch) ? patchSurface(original, 1000, heightScale)
        : patches.some(r => r.slot === slot) ? patchSurface(original, units, heightScale)
        : [...meshes, ...additions, ...localRoofs].some(r => r.slot === slot) ? pairEdges(original, true)
        : paired.some(r => r.slot === slot) ? pairEdges(original) : repairSkin(original);
      const output = fromTile(file, tx, tz).roofs.get(slot);
      expect(output).toEqual(faces.map(({ kind, points }) => ({ kind, points: points.map(([x, y, z]) =>
        [Math.round(x * units) / units, Math.round(y * heightScale) / heightScale, Math.round(z * units) / units]) })));
      const [id] = allRows.find(m => m.slot === slot).osmIds;
      const { buildings, roofs } = fromTile(file, tx, tz);
      const rec = buildings.find(b => b.id === id);
      const base = r => Math.min(...Array.from({ length: r.p.length / 2 },
        (_, i) => height(r.p[2 * i], r.p[2 * i + 1])));
      function fit(raw) {
        if (slot !== 1037 && slot !== 1038) return fitIprRoof(rec, raw ? faces : output, base(rec));
        const bound = new Map([1037, 1038].map(n => [allRows.find(m => m.slot === n).osmIds[0],
          raw ? ringPanels(allSources.find(o => o.slot === n), true) : roofs.get(n)]));
        return fitRidgeRoofs(buildings, bound, base).get(id);
      }
      const source = fit(true), issued = fit(false);
      expect(Math.abs(source.eave - issued.eave)).toBeLessThanOrEqual(.05 + 1e-8);
      expect(issued.details.length).toBe(source.details.length);
    }
    for (const { tx, tz, slot, d93 } of preciseSlots.filter(p => p.d91 || p.d92 || p.d93)) {
      const file = 't_' + tx + '_' + tz + '.bin';
      const original = allSources.find(o => o.slot === slot).faces;
      const faces = d93 ? repairSkin(original) : original;
      const [id] = allRows.find(m => m.slot === slot).osmIds;
      const rec = fromTile(file, tx, tz).buildings.find(b => b.id === id);
      const base = Math.min(...Array.from({ length: rec.p.length / 2 },
        (_, i) => height(rec.p[2 * i], rec.p[2 * i + 1])));
      const source = fitIprRoof(rec, faces, base);
      const retained = faces.filter(f => f.kind !== 2 || Math.hypot(...cross(f.points)) >= .15);
      expect(source).not.toBeNull();
      expect(fitIprRoof(rec, retained, base)).toEqual(source);
      const output = fromTile(file, tx, tz).roofs.get(slot);
      const issued = fitIprRoof(rec, output, base);
      expect(output).toHaveLength(retained.length);
      expect(Math.abs(source.eave - issued.eave)).toBeLessThanOrEqual(.05 + 1e-8);
      // U detailů porovnat i příslušnost k původním lícům, nejen počet.
      const indices = (list, roof) => roof.details.map(t => list.findIndex(f => f.points === t));
      expect(indices(output, issued)).toEqual(indices(retained, source));
      for (const i of indices(output, issued)) {
        const a = cross(retained[i].points), b = cross(output[i].points.map(f32));
        expect(a[0]*b[0] + a[1]*b[1] + a[2]*b[2]).toBeGreaterThan(0);
      }
    }
    const centre = decodeIprTile(Uint8Array.from(read('ipr-3d/t_0_0.bin')).buffer, 0, 0);
    const dorfler = allSources.find(o => o.slot === 2514).faces;
    expect(centre.get(2514)).toEqual(dorfler.map(({ kind, points }) => ({ kind, points: points.map(([x, y, z]) =>
      [Math.round(x * 1e5) / 1e5, Math.round(y * 10) / 10, Math.round(z * 1e5) / 1e5]) })));
    const west = decodeIprTile(Uint8Array.from(read('ipr-3d/t_-4_-1.bin')).buffer, -4, -1).get(4526);
    const raw = allSources.find(o => o.slot === 4526).faces;
    expect(west).toEqual(raw.map(({ kind, points }) => ({ kind, points: points.map(([x, y, z]) =>
      [-2000 + Math.round((x + 2000) * 1e5) / 1e5, Math.round(y * 10) / 10, -500 + Math.round((z + 500) * 1e5) / 1e5]) })));
    const klarov = decodeIprTile(Uint8Array.from(read('ipr-3d/t_-2_-1.bin')).buffer, -2, -1).get(4381);
    const measured = allSources.find(o => o.slot === 4381).faces;
    expect(klarov).toEqual(measured.map(({ kind, points }) => ({ kind, points: points.map(([x, y, z]) =>
      [-1000 + Math.round((x + 1000) * 1e5) / 1e5, Math.round(y * 10) / 10, -500 + Math.round((z + 500) * 1e5) / 1e5]) })));
    const palace = allSources.find(o => o.slot === 3904);
    expect(palace.id).toBe(74160);
    expect(sha(JSON.stringify(palace.faces))).toBe('61ce7d5578c8f556d5f7023521b8e24a4008cfbc54bafd5757dc077c488b4a72');
    const rytirska = decodeIprTile(Uint8Array.from(read('ipr-3d/t_-1_0.bin')).buffer, -1, 0);
    for (const [slot, indices] of [[4340, [13, 16, 17, 23, 25]], [4341, [0, 4, 13, 14]]]) {
      const original = allSources.find(o => o.slot === slot).faces;
      const cut = rytirskaPlateCuts(slot, original);
      expect(cut.flatMap((f, i) => f === original[i] ? [] : [i])).toEqual(indices);
      expect(() => rytirskaPlateCuts(slot, original.map((f, i) => i === indices[0] ? original[indices[1]] : f))).toThrow();
      expect(rytirska.get(slot)).toEqual(cut.map(({ kind, points }) => ({ kind, points: points.map(([x, y, z]) =>
        [-500 + Math.round((x + 500) * 1e5) / 1e5, Math.round(y * 10) / 10, Math.round(z * 1e5) / 1e5]) })));
    }
    checkRytirskaBorder(allSources, streetRecords.values(), rytirska);
    checkRytirskaFans(allSources, streetRecords.values(), rytirska);
    checkVaclavskePlate(allSources, streetRecords);
    const courtyard = allSources.find(o => o.slot === 4028);
    const plate = streetRecords.get(22589);
    const repair = (object, records) => trzisteCourtyard([object], records, terrain.waterLevelAsl)[0];
    const repaired = repair(courtyard, [plate]);
    expect(repaired.faces.flatMap((f, i) => f === courtyard.faces[i] ? [] : [i])).toEqual([5, 6]);
    expect(() => repair(courtyard, [plate, plate])).toThrow();
    const reversed = { ...plate, rings: [plate.rings[0].slice().reverse()] };
    expect(() => repair(courtyard, [reversed])).toThrow();
    expect(() => repair(repaired, [plate])).toThrow();
    const [encoded] = encodeTiles([repaired]);
    const published = decodeIprTile(Uint8Array.from(read('ipr-3d/t_-3_0.bin')).buffer, -3, 0);
    expect(decodeIprTile(Uint8Array.from(encoded.bytes).buffer, -3, 0).get(4028)).toEqual(published.get(4028));
    const original = allSources.find(o => o.slot === 4027).faces;
    const cut = trzistePlateCuts(original);
    const changed = cut.flatMap((f, i) => f === original[i] ? [] : [i]);
    expect(changed).toEqual([12, 14, 15, 18, 21, 34, 36, 46, 49]);
    expect(() => trzistePlateCuts(original.map((f, i) => i === 34 ? original[35] : f))).toThrow();
    const precise = decodeIprTile(Uint8Array.from(read('ipr-3d/t_-3_0.bin')).buffer, -3, 0).get(4027);
    expect(precise).toEqual(cut.map(({ kind, points }) => ({ kind, points: points.map(([x, y, z]) =>
      [-1500 + Math.round((x + 1500) * 1e5) / 1e5, Math.round(y * 10) / 10, Math.round(z * 1e5) / 1e5]) })));
    const before = allSources.find(o => o.slot === 3903).faces;
    const after = nerudovaCut(before);
    const [e, f, a] = before[8].points, c = before[11].points[2];
    expect(cross([e, f, a])[1]).toBeLessThan(0);
    expect(cross([e, f, a].map(f32))[1]).toBeGreaterThan(0);
    expect(after).toEqual(before.map((t, i) => i === 8 ? { kind: 1, points: [c, e, f] } :
      i === 11 ? { kind: 1, points: [a, c, f] } : t));
    const actual = decodeNerudova(read('ipr-3d/' + nerudova)).get(3903);
    for (const [i, face] of after.entries()) {
      for (const [j, [x, y, z]] of face.points.entries()) {
        const [u, h, v] = actual[i].points[j];
        expect(h).toBe(Math.round(y * 10) / 10);
        expect(u).toBeCloseTo(x, 5);
        expect(v).toBeCloseTo(z, 5);
      }
    }
    const moved = structuredClone(before);
    moved[8].points[0][1] += .01;
    expect(() => nerudovaCut(moved)).toThrow();
    expect(() => nerudovaCut(before.map((f, i) => i === 11 ? before[10] : f))).toThrow();
    const josefov = decodeIprTile(Uint8Array.from(read('ipr-3d/t_-1_-1.bin')).buffer, -1, -1);
    const millimetres = allSources.find(o => o.slot === 200).faces;
    expect(josefov.get(200)).toEqual(millimetres.map(({ kind, points }) => ({ kind, points: points.map(([x, y, z]) =>
      [-500 + Math.round((x + 500) * 1e5) / 1e5, Math.round(y * 1000) / 1000, -500 + Math.round((z + 500) * 1e5) / 1e5]) })));
    const panel = allSources.find(o => o.slot === 199).faces;
    expect(cross(panel[12].points)[1]).toBeGreaterThan(0);
    const fixed = josefovPlateCut(panel);
    expect(fixed.flatMap((f, i) => f === panel[i] ? [] : [i])).toEqual([12, 14]);
    expect(() => josefovPlateCut(panel.map((f, i) => i === 14 ? panel[13] : f))).toThrow();
    expect(josefov.get(199)).toEqual(fixed.map(({ kind, points }) => ({ kind, points: points.map(([x, y, z]) =>
      [-500 + Math.round((x + 500) * 1e5) / 1e5, Math.round(y * 10) / 10, -500 + Math.round((z + 500) * 1e5) / 1e5]) })));
    const dm = fixed.filter(f => f.kind === 1).map(f => f.points.map(p => p.map(n => Math.round(n * 10) / 10)));
    expect(dm.filter(t => cross(t)[1] >= 0)).toHaveLength(7);
    for (const slot of [195, 196]) {
      const original = allSources.find(o => o.slot === slot).faces;
      // Výšky i pořadí všech desek včetně úzkých detailů zůstávají v původním kroku.
      const heights = faces => faces.map(f => f.points.map(p => p[1]));
      expect(heights(josefov.get(slot))).toEqual(heights(original).map(t => t.map(y => Math.round(y * 10) / 10)));
    }
    const source = sources.find(o => o.slot === slot);
    checkRoof(source.faces);
    const borders = new Map(proofs.map(p => [p.slot, p]));
    const [tile] = encodeTiles(sources, { borders });
    expect(tile.bytes.equals(bytes)).toBe(true);
    source.faces = faces;
    expect(() => verifyPreciseInputs(allSources, allRows, inputs)).toThrow(/IPRP/);
  }, 30000);
});

// Skutečný worker s přehledem omezeným na jedinou dlaždici. Poškozený
// otisk musí vyřadit i těch šest střech, které jsou uvnitř stále platné.
describe('worker: jeden BIN', () => {
  const tile = { tx: 2, tz: 0 };
  const path = 'ipr-3d/' + file;
  const digest = mesh => mesh && createHash('sha256').update(mesh.position).update(mesh.index).digest('hex');
  const manifest = JSON.parse(read('world/index.json'));
  const terrainSha = sha(unpackTerrainSync(read('terrain.bin')));
  // Celý graf závislostí se znovu vyhodnotí jen při změně registru, worker je nový pokaždé.
  let registered;
  function register(buildings) {
    if (registered === buildings) return;
    registered = buildings;
    vi.resetModules();
    vi.doMock('../../src/data/iprBuildingTiles.json', () => ({ default: buildings }));
  }
  async function visit(state) {
    const body = state === 'short' ? bytes.subarray(0, -1) : bytes;
    const fetch = vi.fn(async url => {
      if (url === 'world/lod.bin') return new Response(encodeLod({ tiles: [lod] }));
      if (url === path) return new Response(body);
      if (url === 'ipr-3d/manifest.json') {
        const catalog = JSON.parse(read(url));
        const entry = catalog.tiles.find(t => t.file === file);
        if (state === 'hash') entry.sha256 = '0'.repeat(64);
        if (state === 'short') Object.assign(entry, { sha256: sha(body), bytes: body.length });
        return Response.json(catalog);
      }
      if (url === 'roads.bin') return new Response(null, { status: 404 });
      return new Response(read(url));
    });
    const worker = { postMessage: vi.fn() };
    vi.stubGlobal('crypto', webcrypto);
    vi.stubGlobal('fetch', fetch);
    vi.stubGlobal('self', worker);
    await importWorldWorker();
    const send = data => worker.onmessage({ data });
    const next = type => vi.waitUntil(() => worker.postMessage.mock.calls.find(([m]) => m.t === type)?.[0],
      { interval: 5, timeout: 3000 });
    send({ t: 'init', dataUrl: '', terrain, terrainSha,
      base: Uint8Array.from(read('world/base.bin')).buffer, manifest });
    send({ t: 'far', overviewPx: 16 });
    await next('farDone');
    const far = (await next('lodTiles')).list[0].geo;
    // Přehled nevyžaduje sousední svět; při načtení dlaždice jej však
    // mohou potřebovat stromy u parkovacích míst.
    expect(fetch.mock.calls.map(([url]) => url)).not.toContain('world/t_1_0.bin');
    send({ t: 'tile', ...tile });
    const near = (await next('tile')).geo;
    const requests = fetch.mock.calls.map(([url]) => url);
    expect(requests.filter(url => url.startsWith('ipr-3d/') && url.endsWith('.bin')))
      .toEqual(state === 'off' ? [] : [path]);
    const peak = faces[34].points[0].map(Math.fround);
    for (const meshes of [near, [far]]) {
      const found = meshes.some(g => g?.index.some(v => peak.every((x, i) => g.position[3 * v + i] === x)));
      expect(found).toBe(state === 'ok');
    }
    return { near: near.map(digest), far: digest(far) };
  }
  const none = {}, listed = { [file]: batch.buildings };
  // Podobu bez registrace srovnávají všechny stavy, postaví se jen jednou.
  let fallback;
  const withoutRegistration = () => fallback ??= (register(none), visit('off'));
  async function visitListed(state) {
    register(listed);
    return visit(state);
  }
  afterEach(() => { vi.unstubAllGlobals(); });
  afterAll(() => {
    vi.doUnmock('../../src/data/iprBuildingTiles.json');
    vi.resetModules();
  });
  it('bez registrace nestahuje žádný BIN a obě LOD nechá z OSM', async () => {
    await withoutRegistration();
  }, 15000);
  it.each([['chybném SHA-256', 'hash'], ['neúplném IPRP', 'short']])('při %s jsou obě LOD jako bez registrace', async (_, state) => {
    const expected = await withoutRegistration();
    expect(await visitListed(state)).toEqual(expected);
  }, 15000);
  it('platný BIN změní obě LOD', async () => {
    const expected = await withoutRegistration();
    const active = await visitListed('ok');
    expect(active.near).not.toEqual(expected.near);
    expect(active.far).not.toBe(expected.far);
  }, 15000);
});
