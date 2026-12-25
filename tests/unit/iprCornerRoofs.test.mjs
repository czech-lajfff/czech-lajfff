import { createHash, webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { beforeD182 } from '../lib/ipr-before-d182.mjs';
import { publishedIpr } from '../lib/ipr-published.mjs';
import { afterEach, expect, it, vi } from 'vitest';
import { decodeIprTile, loadBuildingIpr } from '../../src/data/ipr3d';
import { decodeTerrain, decodeTile, tileFile, unpackTerrainSync } from '../../src/data/worldCodec.mjs';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { coverage, LIMIT } from '../../tools/ipr-3d/roof-overlap.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const buffer = bytes => Uint8Array.from(bytes).buffer;
const read = file => readFileSync('public/data/' + file);
const terrain = decodeTerrain(read('terrain.bin'));
const file = 't_1_-2.bin', slot = 1940, id = 179173628;
const proof = JSON.parse(readFileSync('tools/ipr-3d/borders/t_1_-2.json')).find(p => p.slot === slot);
// D193: nové díly Klimentské leží ve vrstvě IPRA nad zmrazeným souborem s rohem (od bajtu 16).
// Struktura rohu se čte ze zmrazeného souboru, katalog a otisk platí pro celý vydaný soubor.
const full = publishedIpr(read('ipr-3d/' + file)), bin = beforeD182(full);
const shift = full.length === bin.length ? 0 : 16;
const decode = bytes => decodeIprTile(buffer(bytes), 1, -2);
const group = 16 + bin.readUInt32LE(12);

// Samostatně projít adresy a otisky všech dílů (včetně místního).
const parts = [];
let offset = group + 4;
for (const name of [file, ...proof.neighbours]) {
  const start = offset, vertices = start + 8;
  const nv = bin.readUInt16LE(start + 4), nt = bin.readUInt16LE(start + 6);
  offset = vertices + nv * 10 + nt * 7;
  parts.push({ name, start, end: offset, vertices, nv, nt });
}

it('Klimentská: zachová staré plochy a osadí všechny čtyři díly v obou LOD', () => {
  expect(bin.readUInt16LE(group)).toBe(slot);
  expect(bin.readUInt16LE(group + 2)).toBe(4);
  const old = decode(bin.subarray(16, group)), all = decode(bin);
  for (const [s, faces] of old) expect(all.get(s)).toEqual(faces);
  expect(all.size).toBe(old.size + 1);
  for (const { name, start } of parts) {
    expect(tileFile(bin.readInt16LE(start), bin.readInt16LE(start + 2))).toBe(name);
  }
  expect(parts.map(p => sha(bin.subarray(p.start, p.end)))).toEqual(proof.hashes);
  expect(parts.map(p => p.nt)).toEqual([27, 17, 26, 15]);
  const faces = all.get(slot);
  expect(faces).toHaveLength(85);
  expect(coverage(faces.map(f => f.points)).overlap).toBeLessThan(LIMIT);

  const rec = decodeTile(read('world/' + file)).buildings.find(b => b.id === id);
  const ring = Array.from({ length: rec.p.length / 2 }, (_, i) => [rec.p[2 * i], rec.p[2 * i + 1]]);
  const base = Math.min(...ring.map(([x, z]) => sampleHeight(terrain, x, z)));
  const roof = fitIprRoof(rec, faces, base);
  for (const surface of [roof.near, roof.far]) {
    const { gap, outside, overlap } = coverage(surface, [[[...ring, ring[0]]]]);
    expect(gap + outside + overlap).toBeLessThan(LIMIT);
    for (const x of [-1, 1]) for (const z of [-1, 1]) {
      expect(surface.flat().some(p => x * (p[0] - 1000) > .3 && z * (p[2] + 500) > .3)).toBe(true);
    }
  }
});

afterEach(() => vi.unstubAllGlobals());

it.each(parts)('$name: chyba kteréhokoli dílu vyřadí celý BIN bez požadavku na souseda', async part => {
  const { vertices, nv, start, end } = part;
  const missing = Buffer.concat([bin.subarray(0, start), bin.subarray(end)]);
  expect(() => decode(missing)).toThrow();
  missing.writeUInt16LE(3, group + 2);
  expect(() => decode(missing)).toThrow();

  const terrainSha = sha(unpackTerrainSync(read('terrain.bin')));
  const load = () => loadBuildingIpr('/', 1, -2, terrain.waterLevelAsl, terrainSha, async () => buffer(read('world/' + file)));
  const requests = [];
  let body = full;
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('fetch', async url => {
    if (!url.endsWith('.bin')) return new Response(read(url.slice(1)));
    requests.push(url);
    return new Response(body);
  });
  const expected = await load();
  expect(expected.get(id)).toHaveLength(85);
  // U každého dílu nezávisle zkusit výšku i průběh řezu přes obě osy.
  for (const [axis, edge] of [[0, 1000000], [6, -500000]]) {
    const v = Array.from({ length: nv }, (_, i) => vertices + 10 * i)
      .find(o => bin.readInt32LE(o + axis) === edge && bin.readInt32LE(o + 6 - axis) !== (axis ? 1000000 : -500000));
    expect(v).toBeDefined();
    for (const change of [4, 6 - axis]) {
      body = Buffer.from(full);
      body[shift + v + change] ^= 1;
      expect(() => decode(body)).toThrow();
      expect(await load()).toBeNull();
    }
  }
  // Platná struktura, ale porucha mimo řez: musí zasáhnout SHA-256 celého BIN.
  const inside = Array.from({ length: nv }, (_, i) => vertices + 10 * i)
    .find(o => bin.readInt32LE(o) !== 1000000 && bin.readInt32LE(o + 6) !== -500000);
  body = Buffer.from(full);
  expect(inside).toBeDefined();
  body[shift + inside + 4] ^= 1;
  expect(decode(body).size).toBe(expected.size);
  expect(await load()).toBeNull();
  body = full;
  expect(await load()).toEqual(expected);
  expect(new Set(requests)).toEqual(new Set(['/ipr-3d/' + file]));
});

it('odmítne opakovaný díl, cizí slot, vnořený obal a data navíc', () => {
  for (const [at, value] of [[parts[2].start, 1], [group, 1939], [20, 2], [group + 2, 5]]) {
    const bad = Buffer.from(bin);
    bad.writeUInt16LE(value, at);
    expect(() => decode(bad)).toThrow();
  }
  expect(() => decode(Buffer.concat([bin, bin.subarray(parts.at(-1).start)]))).toThrow();
});

// Trojúhelník končí přesně v rohu. Tři díly jsou úplné, čtvrtý není.
const source = { slot: 1, id: 100, invalid: [], sheet: 'A', faces: [
  { kind: 1, points: [[499, 6, 499], [502, 9, 499], [499, 6, 500.5]] },
] };
const approved = {
  owner: 't_0_0.bin', neighbours: ['t_0_1.bin', 't_1_0.bin'], sheet: 'A', ipr: 100,
  input: sha(JSON.stringify(source.faces)),
  hashes: [
    '852683eddb8cf923ed56bedca4b534d0eb307fbc6e4db0576875e3c69857c8ea',
    'f227e318fa83f1648645520b6ff6ff0fee48bd1eaf76e8aa03866c21a7ca7c8b',
    '0ba11bfd57874b5e08c756778196b52b53f4d0a0a9acb5e31ad402fb6444f721',
  ],
};
const pack = (objects, proof = approved) => encodeTiles(objects, { borders: new Map([[1, proof]]) });

it('přesune přesně dva sousední díly, ale žádný jiný slot', () => {
  const other = { slot: 2, faces: [{ kind: 1, points: [[510, 5, 0], [520, 6, 0], [510, 5, 10]] }] };
  const [tile, neighbour] = pack([source, other]);
  expect(neighbour).toEqual(encodeTiles([other])[0]);
  expect(tile).toEqual(pack([source])[0]);
  expect(decodeIprTile(buffer(tile.bytes), 0, 0).get(1)).toHaveLength(4);
  for (const change of [{ sheet: 'B' }, { ipr: 99 }, { input: '0'.repeat(64) }, { owner: 't_1_0.bin' },
    { neighbours: [...approved.neighbours, 't_1_1.bin'] }, { hashes: approved.hashes.slice(1) }]) {
    expect(() => pack([source], { ...approved, ...change })).toThrow();
  }
});

it('počítá společný limit pro původní IPRB i rohové přílohy', () => {
  const objects = [source], borders = new Map([[1, approved]]);
  for (let i = 2; i <= 8; i++) {
    const faces = [{ kind: 1, points: [[499, 7, i], [501, 7, i], [499, 7, i + 1]] }];
    objects.push({ id: i, slot: i, faces });
    borders.set(i, { owner: 't_0_0.bin', neighbour: 't_1_0.bin', ipr: i, input: sha(JSON.stringify(faces)) });
    if (i === 7) expect(encodeTiles(objects, { borders })[0].slots).toHaveLength(7);
  }
  expect(() => encodeTiles(objects, { borders })).toThrow();
});

it('započítá rohovou střechu právě jednou do společné meze 128 objektů', () => {
  const local = Array.from({ length: 128 }, (_, i) => ({
    slot: i + 2, faces: [{ kind: 1, points: [[1, 7, i], [2, 7, i], [1, 7, i + 1]] }],
  }));
  const [tile] = pack([source, ...local.slice(1)]);
  const decoded = decodeIprTile(buffer(tile.bytes), 0, 0);
  expect(decoded.size).toBe(128);
  expect([...decoded.keys()]).toEqual(tile.slots);
  expect(() => pack([source, ...local])).toThrow();
});
