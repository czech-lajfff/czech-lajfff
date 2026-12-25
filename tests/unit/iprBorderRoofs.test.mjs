import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bindIprBuildingTile, decodeIprTile, IPR_MAX_FRAGMENTS } from '../../src/data/ipr3dCodec.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { coverage, LIMIT } from '../../tools/ipr-3d/roof-overlap.mjs';

const roof = (slot, x = 499, z = 10) => ({ slot, id: 100 + slot, faces: [
  { kind: 1, points: [[x, 7, z], [x, 7, z + 4], [x + 2, 9, z]] },
] });
const across = roof(8);
const local = roof(2, 20);
const next = roof(3, 520);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const border = source => [source.slot, {
  ipr: source.id, input: sha(JSON.stringify(source.faces)), owner: 't_0_0.bin', neighbour: 't_1_0.bin',
}];
const pack = objects => encodeTiles(objects, { borders: new Map(objects.map(border)) });
const decode = ({ bytes, tx, tz }) => decodeIprTile(Uint8Array.from(bytes).buffer, tx, tz);

describe('Vlastnictví celé střechy', () => {
  it('přenese jen schválenou část a zachová bajty obou v1 i ostatní objekty souseda', () => {
    const [home, fragment] = encodeTiles([across, local]);
    const [owner, neighbour] = encodeTiles([across, next, local], { borders: new Map([border(across)]) });
    expect(neighbour).toEqual(encodeTiles([next])[0]);
    expect(owner.bytes.subarray(16, 16 + home.bytes.length)).toEqual(home.bytes);
    expect(owner.bytes.subarray(26 + home.bytes.length)).toEqual(fragment.bytes);
    expect(owner.slots).toEqual([2, 8]);
    expect(owner.vertices).toBe(home.vertices + fragment.vertices);
    expect(owner.triangles).toBe(home.triangles + fragment.triangles);
    const faces = decode(owner);
    const links = [{ slot: 2, id: 21 }, { slot: 8, id: 81 }];
    const approved = new Map(links.map(l => [l.slot, l.id]));
    const bound = bindIprBuildingTile(faces, approved, links);
    expect(bound.get(21)).toEqual(decode(home).get(2));
    expect(bound.get(81)).toEqual([...decode(home).get(8), ...decode(fragment).get(8)]);
    expect(bindIprBuildingTile(faces, approved, links.slice(1))).toBeNull();
    expect(bindIprBuildingTile(faces, approved, [links[0], links[0]])).toBeNull();
  });

  it('řadí pokračování podle slotů, nikoli podle pořadí vstupů', () => {
    const rows = Array.from({ length: IPR_MAX_FRAGMENTS }, (_, i) => roof(i + 1, 499, 10 * i));
    const [file] = pack(rows);
    expect(pack([...rows].reverse())).toEqual([file]);
    expect(decode(file).size).toBe(rows.length);
    expect(() => pack([...rows, roof(100, 499, 200)])).toThrow(/fragmentů/);
  });

  it('nepřenese jiný zdroj, jedinou část ani další přesah přes roh', () => {
    const approved = new Map([border(across)]);
    expect(() => encodeTiles([roof(8, 499, 20)], { borders: approved })).toThrow(/zdroj/);
    expect(() => encodeTiles([{ ...across, id: 900 }], { borders: approved })).toThrow(/zdroj/);
    expect(() => pack([local])).toThrow();
    expect(() => pack([roof(1, 499, 499)])).toThrow();
    expect(() => pack([{ ...across, faces: across.faces.map(f => ({ ...f, kind: 3 })) }])).toThrow();
  });
});

describe('Atomické ověření obalu IPRB', () => {
  const [tile] = pack([across]);
  const at = 16 + tile.bytes.readUInt32LE(12); // slot, tx, tz, délka, v1
  const body = at + 10;
  it.each([
    ['verze obalu', 4, 2], ['jiný vlastník', 6, 1], ['bez fragmentu', 10, 0],
    ['nad mezí', 10, IPR_MAX_FRAGMENTS + 1], ['zkrácená místní část', 12, 12],
    ['cizí slot', at, 99], ['stejná dlaždice', at + 2, 0], ['vzdálená', at + 2, 2],
    ['úhlopříčka', at + 4, 1], ['opačný soused', at + 2, 65535], ['krátký fragment', at + 6, 15],
    ['jiná verze v1', body + 4, 2], ['poloha v1', body + 6, 2], ['slot v1', body + 12, 99],
    ['bod vně v1', body + 18, 5001], ['místní bod vně v1', 16 + 18, 5001],
    ['index v1', body + 36, 65535], ['jiná výška řezu', body + 20, 200],
  ])('odmítne celý soubor: %s', (_, offset, value) => {
    const bytes = Buffer.from(tile.bytes);
    bytes.writeUInt16LE(value, offset);
    expect(() => decode({ ...tile, bytes })).toThrow();
  });

  it('odmítne chybějící, přebytečný i opakovaný fragment a vnořený obal', () => {
    const duplicate = Buffer.concat([tile.bytes, tile.bytes.subarray(at)]);
    const nested = Buffer.concat([tile.bytes.subarray(0, body), tile.bytes]);
    nested.writeUInt32LE(tile.bytes.length, at + 6);
    for (const bytes of [tile.bytes.subarray(0, at), tile.bytes.subarray(0, -1), duplicate, nested]) {
      expect(() => decode({ ...tile, bytes })).toThrow();
    }
    duplicate.writeUInt16LE(2, 10);
    expect(() => decode({ ...tile, bytes: duplicate })).toThrow(/duplicitní/);
  });

  it('nepřijme cizí platný v1 stejného slotu se stejnou adresou, ale jiným řezem', () => {
    const [, foreign] = encodeTiles([roof(8, 499, 20)]);
    const bytes = Buffer.concat([tile.bytes.subarray(0, body), foreign.bytes]);
    expect(() => decode({ ...tile, bytes })).toThrow(/řez/);
    const old = encodeTiles([local])[0];
    old.bytes.writeInt16LE(-1, 18);
    expect(() => decode(old)).toThrow('Vrchol mimo dlaždici IPR3');
  });
});

// Otisky obou normálních souborů v1 z encodeTiles([objekt]) přímo ze
// zdrojových PolygonZ, bez obalu. Nezávislé na ostatních domech v dávce.
it.each([
  [3456, 1270978284, -2, 2, 2, 1000,
    'd5f9401f87f1659afd85bc814d775a71e09454ca03a5b099ca3c3fe59acb63c8',
    '56e5ad755eeb0958df10838e67d5bb5770f0fe5161e2c7af7b619ca9920fe560'],
  [2573, 179178951, 0, -2, 2, -500,
    '915c398f9947c27ce6b1a648608a6ce457a4a7e8d181a6ff57e70d72dccf64d6',
    '7da6809df95429512e9cf67e52e378f81378a4ad256b4b0cbe8b96e0bdd35660'],
  [2511, 30279208, 0, 0, 0, 0,
    'd176f7343ece528335e0a7cc112e4fec6c49ab56224f82f02565c78fdbcee148',
    'dc1f5d2cdd269d55c3e860097a85e0a6df7f19e53f8da3713d93611a82694a95'],
  [2512, 30279209, 0, 0, 0, 0,
    '792cbdc84ea0105da98a692c6c3bcdec80c8b0e98e1d733759d15a4dbe55f27c',
    '34b58e6fef58b253633e64ede5633621ae66397ec4d9637602c3e84c86087359'],
  [2513, 30279226, 0, 0, 0, 0,
    'ade59c62874aa7fc6ff7a5a78e4bd3e8be4c7806bf61cd002083e3a53d743324',
    '6d3782f3adce5e3cbff76d86a919bc6fdf7d17aab5cdec5b6124a588d9c5be8a'],
  [4342, 27859077, -1, 0, 2, 0,
    '6d3ac4a39f18d40dc2bda1e8b7f5a67b382a9e1da898d2b8f79b8b9e7798512d',
    '54c7c35bb47464cb76fc8552392f98574f477a299a5b911c8d3cb513ab394e15'],
  [198, 27820694, -1, -1, 2, 0,
    'c8c93f3e6be2bb417e5b9e65e16db4660b24fe81e9d7251eb43461d756d5338f',
    'e68c8e269e4ba565d8a3864b48beb3157d28c51d356ee4b1d558e95bc08f3abe'],
  [197, 141887076, -1, -1, 0, 0,
    '1bb9e1f247a64c163894a47fa66112f25aae5a2a2bdc8d3057a8ab0288789831',
    '12ef6ff89973c184eff27885a194eed3f70e924f6ddcdbe227421635331f9724'],
  [639, 30428746, 0, -1, 2, -500,
    '5554968de71e6eea34ac45009682b34dbdf35469926556adaef2f8d3acb19c2a',
    'e764d6e8f470ceee170797588b882dccfaf6496afd441fa51a12bf8619284bca'],
])('Slot %i: obě měřené části a úplné osazení v obou LOD', (slot, id, tx, tz, axis, edge, first, second) => {
  const file = tileFile(tx, tz);
  const bytes = readFileSync('public/data/ipr-3d/' + file);
  const faces = decode({ bytes, tx, tz }).get(slot);
  const parts = encodeTiles([{ slot, faces }]);
  expect(parts.map(p => sha(p.bytes))).toEqual([first, second]);

  const terrain = decodeTerrain(readFileSync('public/data/terrain.bin'));
  const rec = decodeTile(readFileSync('public/data/world/' + file)).buildings.find(b => b.id === id);
  const ring = p => Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
  const base = Math.min(...ring(rec.p).map(([x, z]) => sampleHeight(terrain, x, z)));
  const footprint = [[rec.p, ...(rec.holes ?? [])].map(p => [...ring(p), [p[0], p[1]]])];
  const fitted = fitIprRoof(rec, faces, base);
  for (const surface of [fitted.near, fitted.far]) {
    const { gap, outside, overlap } = coverage(surface, footprint);
    expect(gap + outside + overlap).toBeLessThan(LIMIT);
    expect(surface.flat().some(p => p[axis] < edge)).toBe(true);
    expect(surface.flat().some(p => p[axis] > edge)).toBe(true);
  }
});
