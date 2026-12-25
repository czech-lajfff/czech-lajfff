import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { bindIprBuildingTile, decodeIprTile, type IprFace } from '../../src/data/ipr3dCodec.mjs';
import { tileFile } from '../../src/data/worldCodec.mjs';
import { buildings } from '../../tools/ipr-3d/batches/t_-2_-1.json';
import proofs from '../../tools/ipr-3d/borders/t_-2_-1.json';
// @ts-expect-error Offline kodér bez deklarací
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
// @ts-expect-error Testovací pomocník bez deklarací
import { beforeD182 } from '../lib/ipr-before-d182.mjs';

const slot = 4380, owner = 't_-2_-1.bin';
const proof = proofs.find(p => p.slot === slot)!;
// Zmrazený základ pod vrstvou IPRA (D182); nové sloty vrstvy se ověřují zvlášť.
const published = readFileSync('public/data/ipr-3d/' + owner);
const issued = beforeD182(published);
const end = 16 + issued.readUInt32LE(12);
const bin = issued.subarray(16, end);
const sha = (data: Uint8Array | string) => createHash('sha256').update(data).digest('hex');
const digest = (data: unknown) => sha(JSON.stringify(data));
const decode = (bytes: Buffer) => decodeIprTile(Uint8Array.from(bytes).buffer, -2, -1);
const tile = decode(issued);
const frozen = buildings.filter(b => tile.has(b.slot));
const faces = tile.get(slot)!;
const group = 16 + bin.readUInt32LE(12);

function part(start: number) {
  const name = tileFile(bin.readInt16LE(start), bin.readInt16LE(start + 2));
  const vertices = bin.readUInt16LE(start + 4), triangles = bin.readUInt16LE(start + 6);
  return { name, start, vertices, triangles, end: start + 8 + 10 * vertices + 7 * triangles };
}
const home = part(group + 4), south = part(home.end), east = part(south.end);
const parts = [home, south, east];

it('Klárov: zachová 30 střech D26 a při opakovaném ořezu zabalí tentýž BIN', () => {
  expect(digest(buildings.slice(0, 30))).toBe('6b17187e351f38d54f7de85740d9704863a09403f7ddfc35be7acc450e660c79');
  expect(digest([...tile].slice(0, 30))).toBe('4590d1013eea4fcde54cded8dbef242201d0d538d83498e4d5599d7a335fc5d8');
  expect(proof).toMatchObject({ owner, osm: 30123659, ipr: 78904, sheet: '57-1',
    input: '375bf086a099586cc6fbcb13a39749aba50f6a47e6ab214495e696f4c175b3f3' });
  const approved = new Map(frozen.map(b => [b.slot, b.id]));
  expect(bindIprBuildingTile(tile, approved, frozen)?.get(proof.osm)).toBe(faces);
  const current = decode(published);
  expect([...current].slice(0, tile.size)).toEqual([...tile]);
  expect([...current.keys()].slice(tile.size)).toEqual(buildings.filter(b => !tile.has(b.slot)).map(b => b.slot));
  expect(bin.readUInt16LE(group)).toBe(slot);
  expect(bin.readUInt16LE(group + 2)).toBe(3);
  expect(parts.map(p => p.name)).toEqual([owner, 't_-2_0.bin', 't_-1_-1.bin']);
  expect(proof.neighbours).toEqual([south.name, east.name]);
  expect(parts.map(p => sha(bin.subarray(p.start, p.end)))).toEqual(proof.hashes);
  expect(parts.map(p => p.triangles)).toEqual([57, 21, 7]);
  expect(faces).toHaveLength(85);

  // Není to otisk PolygonZ: záleží i na pořadí všech dekódovaných ploch.
  const borders = new Map(proofs.map(({ slot, owner, neighbour, ipr }) =>
    [slot, { owner, neighbour, ipr, input: digest(tile.get(slot)) }]));
  const pack = (list: IprFace[]) => encodeTiles(frozen.map(b => ({
    slot: b.slot, id: b.iprId, faces: b.slot === slot ? list : tile.get(b.slot),
  })), { borders });
  const files = pack(faces);
  expect(files).toHaveLength(1);
  expect(files[0].bytes.equals(issued)).toBe(true);
  for (const list of [faces.slice(0, -1), [...faces].reverse()]) {
    borders.get(slot)!.input = digest(list);
    expect(() => pack(list)).toThrow();
  }
});

it('shodují se všechny úseky i obě kóty na x = −500 a z = 0', () => {
  const local = faces.slice(0, home.triangles);
  const split = home.triangles + south.triangles;
  const cuts = [
    { axis: 0, edge: -500, count: 6, other: faces.slice(split) },
    { axis: 2, edge: 0, count: 13, other: faces.slice(home.triangles, split) },
  ];
  for (const { axis, edge, count, other } of cuts) {
    const profile = (list: IprFace[]) => list.flatMap(({ kind, points }) => {
      const ends = points.filter(p => p[axis] === edge).map(p => p.join()).sort();
      return ends.length === 2 ? [kind + ':' + ends.join(';')] : [];
    }).sort();
    expect(profile(local)).toHaveLength(count);
    expect(profile(other)).toEqual(profile(local));
  }
});

it.each(parts)('$name: neprojde vynechání dílu ani změna jediné kóty či polohy na řezu', p => {
  const missing = Buffer.concat([bin.subarray(0, p.start), bin.subarray(p.end)]);
  expect(() => decode(missing)).toThrow();
  missing.writeUInt16LE(2, group + 2);
  expect(() => decode(missing)).toThrow();
  let checked = 0;
  for (let i = 0; i < p.vertices; i++) {
    const v = p.start + 8 + 10 * i;
    const x = bin.readInt32LE(v), z = bin.readInt32LE(v + 6);
    if (x !== -500000 && z !== 0) continue;
    for (const offset of [4, z === 0 ? 0 : 6]) {
      const bad = Buffer.from(bin);
      bad[v + offset] ^= 1;
      expect(() => decode(bad)).toThrow();
    }
    checked++;
  }
  expect(checked).toBeGreaterThan(0);
});

it('nepřijme záměnu čísel sousedů ani náhradu chybějícího dílu druhým', () => {
  const swapped = Buffer.from(bin);
  bin.copy(swapped, south.start, east.start, east.start + 4);
  bin.copy(swapped, east.start, south.start, south.start + 4);
  expect(() => decode(swapped)).toThrow();
  for (const [lost, other] of [[south, east], [east, south]]) {
    const bad = Buffer.concat([bin.subarray(0, lost.start + 4),
      bin.subarray(other.start + 4, other.end), bin.subarray(lost.end)]);
    expect(() => decode(bad)).toThrow();
  }
});

it('Klárov: jediný původní IPRB v2 uvnitř IPRP zachová všechny sloty i pořadí', () => {
  expect(bin).toHaveLength(10149);
  expect(sha(bin)).toBe('802ca190786155e873d06c9a5b4b1034eede8df7b6686854d70d9b5edadf1c2d');
  const base = decode(bin);
  expect([...tile].slice(0, base.size)).toEqual([...base]);
  expect([...tile.keys()].slice(base.size)).toEqual([4381, 4382, 4383, 4384, 4385, 4386]);
  expect(digest(tile.get(4381))).toBe('6be59a58974f4f662c33f60fb51e8f720351b0fdb86efefcb104095b47438b8a');
  expect(digest(tile.get(4383))).toBe('035b4c4710095057566e96ad4341aeddb577c8ef6bc63ec2288a9ebbf0103f5e');
  expect(digest(tile.get(4384))).toBe('f16e848361e78918c5c5d5bb3d5e4a641c116370b455445acd749212abc4c04f');
  expect(digest(tile.get(4385))).toBe('9b56da6ea4739ff0a265d5b7d70ee81737692bb3a838e061ef302f92d89c963c');
  expect(digest(tile.get(4386))).toBe('ac9228f0a38b34b515088e75afad3d3f36d6a28b003bc7d8ffb450aae5aa76d1');
  expect(digest(tile.get(4382))).toBe('401e6964c63e9ff10bdf30aca9ef0174d7edd469ff512a3172c59d776880e12a');
});

it('Klárov: odmítne celý IPRP při poškození nebo záměně v kterékoli vrstvě', () => {
  const local = 16 + 16, first = local + 16 + bin.readUInt32LE(28);
  for (const at of [
    4, 6, 8, 10, 12, 16, 20, 22, 24, 26, 28, local, local + 4, local + 10, local + 12,
    local + 16 + 12, first, first + 2, first + 4, first + 6, 16 + group, 18 + group,
    ...parts.flatMap(p => [16, 18, 20, 22].map(d => d + p.start)),
    end, end + 2, end + 4,
  ]) {
    const bad = Buffer.from(issued);
    bad[at] ^= 1;
    expect(() => decode(bad), String(at)).toThrow();
  }
  for (const offset of [16, local, local + 16, first + 10]) {
    const nested = Buffer.from(issued);
    issued.copy(nested, offset, 0, 6);
    expect(() => decode(nested)).toThrow();
  }
  for (const part of parts) {
    const bad = Buffer.from(issued);
    const v = 16 + part.start + 8;
    let i = v;
    while (i < v + part.vertices * 10 && bad.readInt32LE(i) !== -500000 && bad.readInt32LE(i+6) !== 0) i += 10;
    expect(i).toBeLessThan(v + part.vertices * 10);
    bad[i+4] ^= 1;
    expect(() => decode(bad)).toThrow();
  }
  const outside = Buffer.from(issued);
  outside.writeInt32LE(-1, end + 6);
  expect(() => decode(outside)).toThrow();
  expect(() => decode(issued.subarray(0, -1))).toThrow();
});
