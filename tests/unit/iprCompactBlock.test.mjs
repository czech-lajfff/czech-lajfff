import { readPublishedIpr } from '../lib/ipr-published.mjs';
import { beforeD101 } from '../lib/ipr-before-d87.mjs';
import { beforeD87 } from '../lib/ipr-before-d87.mjs';
import { createHash } from 'node:crypto';
import { beforeD40, beforeD55, beforeD61, beforeD85 } from '../lib/ipr-before-d40.mjs';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { expandIprBlock, IPRC_MAGIC } from '../../src/data/iprCompactBlock.mjs';
import { compactIprBlock } from '../../tools/ipr-3d/compact-block.mjs';
import orders from '../../tools/ipr-3d/vertex-order.json';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';

const expand = b => Buffer.from(expandIprBlock(new DataView(b.buffer, b.byteOffset, b.length)).buffer);
const decode = b => decodeIprTile(Uint8Array.from(b).buffer, -1, 0);
const published = beforeD87(readPublishedIpr('public/data/ipr-3d/t_-1_0.bin'));
// IPRP obsahuje IPRB v1 s kompaktní místní částí a pěti pokračováními.
const bytes = published.subarray(16, 16 + published.readUInt32LE(12));
const end = 16 + bytes.readUInt32LE(12);
const local = bytes.subarray(16, end);

it('Rytířská: inverze číslování obnoví IPR3 i celý soubor D64 po bajtech', () => {
  expect(published.toString('ascii', 0, 4)).toBe('IPRP');
  const sha = b => createHash('sha256').update(b).digest('hex');
  expect(sha(published)).toBe('9e2e84ad8858a60282b3dd691e8a2851b8413e38a982b343d79a28a159d59529');
  expect(sha(bytes)).toBe('02dfc3c26f2b20c8f516a3fd96dccb1f9cb88d8f21eb8bd47a37c499743ebcbf');
  const proofs = JSON.parse(readFileSync('tools/ipr-3d/borders/t_-1_0.json')).filter(p => p.slot !== 4344 && p.slot !== 4345);
  const objects = Array.from(decode(bytes), ([slot, faces]) => ({ slot, faces }));
  const borders = new Map(proofs.map(proof => {
    const obj = objects.find(o => o.slot === proof.slot);
    obj.id = proof.ipr;
    const input = createHash('sha256').update(JSON.stringify(obj.faces)).digest('hex');
    return [proof.slot, { ...proof, input }];
  }));
  const d64 = objects.filter(o => o.slot !== 4343);
  const previous = d64.filter(o => o.slot !== 4342);
  const oldBorders = new Map(borders);
  oldBorders.delete(4342);
  const [base] = encodeTiles(previous, { borders: oldBorders, compactAbove: 16384 });
  expect(createHash('sha256').update(base.bytes).digest('hex')).toBe('0d475d33459515ced657799f972f17316993ff9074f01449bcb1e6e1a384af78');
  const [plain] = encodeTiles(objects, { borders });
  const rawEnd = 16 + plain.bytes.readUInt32LE(12);
  expect(local.readUInt32BE()).toBe(IPRC_MAGIC);
  // Nový index → původní index. Nezávisle na převodníku přestavíme
  // tabulky vrcholů i všechny odkazy. Druhy ploch a pořadí líců zůstanou.
  const raw = expand(local), restored = Buffer.from(raw);
  const pin = orders['t_-1_0.iprc'];
  expect(sha(raw)).toBe(pin.sha256);
  for (const { slot } of proofs) expect(pin.order[slot]).toBeUndefined();
  let at = 12;
  for (let i = 0; i < raw.readUInt16LE(10); i++) {
    const order = pin.order[raw.readUInt16LE(at)];
    const nv = raw.readUInt16LE(at + 2), nt = raw.readUInt16LE(at + 4);
    at += 6;
    if (order) {
      expect([...order].sort((a, b) => a - b)).toEqual(Array.from({ length: nv }, (_, j) => j));
      order.forEach((v, j) => raw.copy(restored, at + 6*v, at + 6*j, at + 6*j + 6));
      for (let j = 0; j < nt; j++) for (let k = 0; k < 3; k++) {
        const pos = at + 6*nv + 7*j + 2*k;
        restored.writeUInt16LE(order[raw.readUInt16LE(pos)], pos);
      }
    }
    at += 6*nv + 7*nt;
  }
  expect(at).toBe(raw.length);
  expect(sha(restored)).toBe(pin.source);
  expect(restored.equals(plain.bytes.subarray(16, rawEnd))).toBe(true);
  expect(plain.bytes.subarray(rawEnd).equals(bytes.subarray(end))).toBe(true);
  expect(encodeTiles(objects.reverse(), { borders, compactAbove: 16384 })[0].bytes.equals(bytes)).toBe(true);
  expect(gzipSync(bytes, { level: 9 }).length).toBeLessThanOrEqual(16384);
  const roofs = decode(published);
  expect(roofs.size).toBe(122);
  const exact = [4338, 4339, 4340, 4341].map(slot => ({ slot, faces: roofs.get(slot) }));
  // Z místní části se odstraní pouze koncový dům. Pět příloh a přesné
  // střechy se kopírují přímo, v obou hlavičkách opravíme délku obsahu.
  const priorRaw = Buffer.from(restored.subarray(0, restored.length - (6 + 32*6 + 40*7)));
  expect(restored.readUInt16LE(priorRaw.length)).toBe(4343);
  priorRaw.writeUInt16LE(raw.readUInt16LE(10) - 1, 10);
  expect(sha(priorRaw)).toBe('a7d3b96bd7eed87c88dd81818884e6e4522a242f6b160b84968de9dd15badb80');
  const block = compactIprBlock(priorRaw);
  const old = Buffer.concat([bytes.subarray(0, 16), block, bytes.subarray(end)]);
  old.writeUInt32LE(block.length, 12);
  expect(sha(old)).toBe('973139db7980726d6a8e8d7eb21ff1981e31cde1db518a36849753a7fb5c748c');
  const file = Buffer.concat([published.subarray(0, 16), old, published.subarray(16 + bytes.length)]);
  file.writeUInt32LE(old.length, 12);
  expect(sha(file)).toBe('253f51694b0391bedbc0b39577e57931b4c27765a066f881479d3269778fb4ad');
  expect(encodeTiles([...d64, ...exact], { borders, compactAbove: 16384 })[0].bytes.equals(file)).toBe(true);
  roofs.delete(4343);
  expect(roofs).toEqual(decode(file));
  const changed = objects.map(o => o.slot === 4343 ? { ...o, faces: o.faces.slice(1) } : o);
  expect(() => encodeTiles(changed, { borders, compactAbove: 16384 })).toThrow(/připnut/);
  const [d60] = encodeTiles([...previous, ...exact], { borders: oldBorders, compactAbove: 16384 });
  expect(createHash('sha256').update(d60.bytes).digest('hex')).toBe('d988164a811abbbefd2a0cf9fe5d374c75cc8c8f56e3bbe489a47518031d9513');
  // D60 připojuje dva záznamy. Po vrácení počtu zbude přesně celý soubor D36.
  const prior = Buffer.from(d60.bytes.subarray(0, 28849));
  prior.writeUInt16LE(2, 10);
  expect(createHash('sha256').update(prior).digest('hex')).toBe('a2ba544dd838dea0b9b48f34bf20f55302fe3996dd35274b47706b5e9e0cdcc6');
  objects.push(...exact);
  expect(encodeTiles(objects, { borders, compactAbove: 16384 })[0].bytes.equals(published)).toBe(true);
  expect(gzipSync(published, { level: 9 }).length).toBeLessThanOrEqual(16384);
});

it('nepřijme samostatný IPRC, vnoření, záměnu polohy, slotů ani kompaktní přílohu', () => {
  expect(() => decode(local)).toThrow();
  for (const change of [
    b => b.write('IPRB', 16),
    b => b.writeInt16LE(0, 16 + 6),
    b => b.writeUInt16LE(local.readUInt16LE(12), 16 + 18),
    b => b.writeUInt16LE(65535, 16 + 12),
    b => b.writeUInt32LE(local.length - 1, 12),
    b => b.writeUInt32LE(local.length + 1, 12),
  ]) {
    const broken = Buffer.from(bytes);
    change(broken);
    expect(() => decode(broken)).toThrow();
    const damaged = Buffer.from(published);
    broken.copy(damaged, 16);
    expect(() => decode(damaged)).toThrow();
  }
  const next = end + 10 + bytes.readUInt32LE(end + 6);
  const fragment = compactIprBlock(bytes.subarray(end + 10, next));
  const nested = Buffer.concat([bytes.subarray(0, end + 10), fragment, bytes.subarray(next)]);
  nested.writeUInt32LE(fragment.length, end + 6);
  expect(() => decode(nested)).toThrow();
});

// Dvě plochy, čtyři vrcholy, obě krajní hodnoty i16 a záporné rozdíly.
const a = [-10, -3276.8, 2], b = [-2, 3276.7, 3], c = [-8, -3276.8, 5], d = [-7, 0, 7];
const [{ bytes: original }] = encodeTiles([{ slot: 2, faces: [
  { kind: 1, points: [a, b, c] }, { kind: 2, points: [d, c, b] },
] }]);
const block = compactIprBlock(original);

it('zachová znaménka i16, druh a pořadí všech indexů, neodřízne horní bajt', () => {
  expect(expand(block)).toEqual(original);
  const wide = Buffer.from(original);
  wide.writeUInt16LE(256, 42);
  expect(() => compactIprBlock(wide)).toThrow();
  expect(() => compactIprBlock(block)).toThrow();
});

it('kontroluje tabulku i přesné délky před alokací IPR3', () => {
  for (const [pos, value] of [[4, 2], [10, 0], [10, 129], [12, 0], [14, 2], [14, 257], [16, 0]]) {
    const bad = Buffer.from(block);
    bad.writeUInt16LE(value, pos);
    expect(() => expand(bad)).toThrow();
  }
  expect(() => expand(block.subarray(0, -1))).toThrow();
  expect(() => expand(Buffer.concat([block, Buffer.alloc(1)]))).toThrow();
  const large = Buffer.alloc(18 + 24 + 4 * 10000);
  block.copy(large);
  large.writeUInt16LE(10000, 16);
  expect(() => expand(large)).toThrow(/délka/);
});

it('odmítne cizí a degenerované indexy, záměnu třídy a duplicity včetně opačného vinutí', () => {
  // 18 B hlavička a tabulka, 12 + 12 B rozdíly, 2 druhy, 6 indexů.
  for (const [offset, value] of [[42, 3], [44, 4], [45, 0]]) {
    const bad = Buffer.from(block);
    bad[offset] = value;
    expect(() => expand(bad)).toThrow();
  }
  const point = Buffer.from(block);
  point.fill(0, 21, 24).fill(0, 33, 36);
  expect(() => expand(point)).toThrow(/Duplicitní vrchol/);
  const face = Buffer.from(block);
  face[43] = 1;
  face.set([2, 1, 0], 47);
  expect(() => expand(face)).toThrow(/Duplicitní plocha/);
});

it.each([
  [-1, 1, 128, 'c65d60bcabfdcbae6366c146bffa5df929a9ffad5da35ec5c1d115801b51a23c'],
  [0, -1, 125, 'caf4b83e808851502e7eaaba831629f212c864a3da0a2f5d4271712dc1e5022d'],
])('samostatný IPRC %i/%i obnoví celý připnutý IPR3 a odmítne záměnu', (x, z, count, sha) => {
  const file = readPublishedIpr(`public/data/ipr-3d/t_${x}_${z}.bin`);
  const prior = x === 0 ? beforeD40(file) : file;
  const block = x === 0 ? prior.subarray(16, 16 + prior.readUInt32LE(12)) : prior;
  const unpack = (b, tx = x, tz = z) => decodeIprTile(Uint8Array.from(b).buffer, tx, tz);
  const raw = expand(block);
  expect(createHash('sha256').update(raw).digest('hex')).toBe(sha);
  expect(compactIprBlock(raw)).toEqual(block);
  const tile = unpack(block);
  expect(tile.size).toBe(count);
  expect(tile).toEqual(unpack(raw));
  const objects = Array.from(tile, ([slot, faces]) => ({ slot, faces }));
  const pack = () => encodeTiles(objects, { compactAbove: 16384 });
  expect(pack()[0].bytes).toEqual(block);
  // Zachovat první slot, vyjmout druhý ze starší části s připnutým otiskem.
  objects.splice(1, 1);
  expect(pack).toThrow(/připnutého vstupu/);

  const [otherX, otherZ] = x === -1 ? [0, -1] : [-1, 1];
  expect(() => unpack(block, otherX, otherZ)).toThrow();
  const swapped = Buffer.from(block);
  swapped.writeInt16LE(otherX, 6);
  swapped.writeInt16LE(otherZ, 8);
  expect(() => unpack(swapped, otherX, otherZ)).toThrow(/slot/);
  const elsewhere = Buffer.from(block);
  elsewhere.writeInt16LE(0, 6);
  elsewhere.writeInt16LE(0, 8);
  expect(() => unpack(elsewhere, 0, 0)).toThrow();
  for (const change of [
    b => b.write('IPRB'), b => b.write('IPRP'), b => b.writeUInt16LE(2, 4),
    b => b.writeUInt16LE(129, 10), b => b.writeUInt16LE(b.readUInt16LE(12), 18),
    b => b.writeUInt16LE(257, 14), b => b.writeUInt8(255, b.length - 1),
  ]) {
    const bad = Buffer.from(block);
    change(bad);
    expect(() => unpack(bad)).toThrow();
  }
  expect(() => unpack(block.subarray(0, -1))).toThrow();
  expect(() => unpack(Buffer.concat([block, block]))).toThrow();
});

const issued = [
  { name: 'Týn', tx: 0, length: 27890, first: 512, count: 125,
    sha: 'e676ee5e572e7b57701fc172e1569eaad7ef7383632e40e995138a47041941a4' },
  { name: 'Josefov', tx: -1, length: 22376, first: 128, count: 67,
    sha: 'b98cdf2fe1ab4eae82b212d7154034df60b9d37c75810af73cdc631740389228' },
].map(row => {
  const latest = readPublishedIpr(`public/data/ipr-3d/t_${row.tx}_-1.bin`);
  const current = row.tx === -1 ? beforeD55(latest) : latest;
  const file = beforeD40(current);
  return { ...row, current, file, inner: file.subarray(16, 16 + row.length) };
});

for (const { name, tx, length, first, count, sha, file, inner } of issued) {
  const unpack = b => decodeIprTile(Uint8Array.from(b).buffer, tx, -1);
  const at = 16 + length;
  it(`${name}: IPRP zachová celý IPRC v1 i po novém zabalení a přidá právě dva sloty`, () => {
    expect(file.toString('ascii', 0, 4)).toBe('IPRP');
    expect(file.readUInt16LE(4)).toBe(3);
    expect(file.readUInt32LE(12)).toBe(length);
    expect(createHash('sha256').update(inner).digest('hex')).toBe(sha);
    const tile = unpack(file);
    expect([...tile.keys()]).toEqual(Array.from({ length: count + 2 }, (_, i) => first + i));
    for (const [slot, faces] of unpack(inner)) expect(tile.get(slot)).toEqual(faces);
    const objects = Array.from(tile, ([slot, faces]) => ({ slot, faces }));
    expect(encodeTiles(objects.reverse(), { compactAbove: 16384 })[0].bytes.equals(file)).toBe(true);
    expect(gzipSync(file, { level: 9 }).length).toBeLessThanOrEqual(16384);
  });

  it(`${name}: odmítne celý IPRP s vnořením, cizím základem, poškozenou tabulkou nebo přílohou`, () => {
    const swapped = issued.find(row => row.tx !== tx);
    for (const other of [file, swapped.file, swapped.inner, published, bytes, expand(inner), readPublishedIpr('public/data/ipr-3d/t_-1_1.bin')]) {
      const bad = Buffer.concat([file.subarray(0, 16), other, file.subarray(at)]);
      bad.writeUInt32LE(other.length, 12);
      expect(() => unpack(bad)).toThrow();
    }
    for (const change of [
      b => b.write('IPRP', 16), b => b.write('IPRB', 16), b => b.writeUInt16LE(2, 20),
      b => b.writeInt16LE(swapped.tx, 22), b => b.writeUInt16LE(count - 1, 26),
      b => b.writeUInt16LE(first, 34), b => b.writeUInt16LE(first + 127, 28 + (count - 1) * 6),
      b => b.writeUInt8(255, at - 1), b => b.writeUInt16LE(first + count - 1, at),
      b => b.writeUInt16LE(1, 10), b => b.writeUInt16LE(3, 10),
    ]) {
      const bad = Buffer.from(file);
      change(bad);
      expect(() => unpack(bad)).toThrow();
    }
    expect(() => unpack(Buffer.concat([file, inner]))).toThrow();
    expect(() => unpack(file.subarray(0, -1))).toThrow();
  });
}

it('Josefov: po expanzi zachová původní IPR3 včetně pořadí vrcholů ve slotech 128–192', () => {
  const file = issued.find(row => row.tx === -1).inner;
  const unpack = b => decodeIprTile(Uint8Array.from(b).buffer, -1, -1);
  const raw = expand(file);
  const tile = unpack(file);
  expect([...tile.keys()]).toEqual(Array.from({ length: 67 }, (_, i) => 128 + i));
  expect(tile).toEqual(unpack(raw));
  // Nové sloty jsou na konci IPR3. V původním bloku se změnil jen počet v hlavičce.
  const prior = Buffer.from(raw.subarray(0, 29061));
  prior.writeUInt16LE(65, 10);
  expect(createHash('sha256').update(prior).digest('hex')).toBe('7b13fda7a5bbcc01f2ffa3636afe95c7bb4c56b9db015769d10a0a4683f65c1c');
  for (const [slot, faces] of unpack(prior)) expect(tile.get(slot)).toEqual(faces);
  const objects = Array.from(tile, ([slot, faces]) => ({ slot, faces }));
  const pack = rows => encodeTiles(rows, { compactAbove: 16384 })[0].bytes;
  expect(pack(objects).equals(file)).toBe(true);
  expect(pack(objects.reverse()).equals(file)).toBe(true);
  expect(() => pack(objects.filter(o => o.slot !== 192))).toThrow(/připnutého vstupu/);
  expect(gzipSync(file, { level: 9 }).length).toBeLessThanOrEqual(16384);
});

it('Josefov: odmítne cizí sloty, záměnu polohy, poškození i další obal', () => {
  const file = issued.find(row => row.tx === -1).inner;
  const unpack = b => decodeIprTile(Uint8Array.from(b).buffer, -1, -1);
  for (const change of [
    b => b.writeInt16LE(0, 6), b => b.writeInt16LE(1, 8), b => b.writeUInt16LE(129, 10),
    b => b.writeUInt16LE(127, 12), b => b.writeUInt16LE(128, 18),
    b => b.writeUInt16LE(256, 12 + 6 * 66), b => b.writeUInt8(255, b.length - 1),
  ]) {
    const bad = Buffer.from(file);
    change(bad);
    expect(() => unpack(bad)).toThrow();
  }
  expect(() => unpack(file.subarray(0, -1))).toThrow();
  expect(() => unpack(Buffer.concat([file, file]))).toThrow();
  for (const [magic, version] of [['IPRB', 1], ['IPRB', 2], ['IPRP', 3]]) {
    const header = Buffer.from(file.subarray(0, 16));
    header.write(magic);
    header.writeUInt16LE(version, 4);
    header.writeUInt16LE(1, 10);
    header.writeUInt32LE(file.length, 12);
    expect(() => unpack(Buffer.concat([header, file]))).toThrow();
  }
});

for (const { name, tx, current, file, first, count } of issued) {
  const unpack = b => decodeIprTile(Uint8Array.from(b).buffer, tx, -1);
  const slot = first + count + 2;
  const fragment = 32 + current.readUInt32LE(28);
  const extra = fragment + 10;

  it(`${name}: D40 spojí oba díly pod jedním slotem a zachová celý původní soubor`, () => {
    const roofs = unpack(current);
    expect(roofs.size).toBe(count + 3);
    for (const [key, faces] of unpack(file)) expect(roofs.get(key)).toEqual(faces);
    expect(current.toString('ascii', 16, 20)).toBe('IPRB');
    expect(current.readUInt16LE(26)).toBe(1);
    expect(current.readUInt32BE(32)).toBe(IPRC_MAGIC);
    expect(current.readUInt16LE(fragment)).toBe(slot);
    expect(current.toString('ascii', extra, extra + 4)).toBe('IPR3');
    const [proof] = JSON.parse(readFileSync(`tools/ipr-3d/borders/t_${tx}_-1.json`));
    const input = createHash('sha256').update(JSON.stringify(roofs.get(slot))).digest('hex');
    const borders = new Map([[slot, { ...proof, input }]]);
    const objects = Array.from(roofs, ([s, faces]) => ({ slot: s, faces, id: s === slot ? proof.ipr : undefined }));
    for (const rows of [objects, [...objects].reverse()]) {
      const tiles = encodeTiles(rows, { borders, compactAbove: 16384 });
      expect(tiles).toHaveLength(1);
      expect(tiles[0].bytes.equals(current)).toBe(true);
    }
    expect(gzipSync(current, { level: 9 }).length).toBeLessThanOrEqual(16384);
  });

  it(`${name}: odmítne poškozený nebo cizí díl, další obal i nestejnou výšku řezu`, () => {
    expect(() => unpack(current.subarray(16, 16 + current.readUInt32LE(12)))).toThrow();
    expect(() => unpack(issued.find(row => row.tx !== tx).current)).toThrow();
    for (const change of [
      b => b.write('IPRP', 16), b => b.writeUInt16LE(2, 20), b => b.writeUInt16LE(2, 26),
      b => b.write('IPRB', 32), b => b.writeUInt16LE(first, 50), b => b.writeUInt16LE(first, fragment),
      b => b.writeInt16LE(1, fragment + 2), b => b.writeUInt32LE(0, fragment + 6),
      b => b.write('IPRB', extra), b => b.write('IPRP', extra), b => b.write('IPRC', extra),
      b => b.writeUInt16LE(slot - 1, extra + 12), b => b.writeUInt16LE(2, extra + 10),
    ]) {
      const bad = Buffer.from(current);
      change(bad);
      expect(() => unpack(bad)).toThrow();
    }
    const raised = Buffer.from(current);
    for (let i = 0; i < raised.readUInt16LE(extra + 14); i++) {
      const y = extra + 20 + 6 * i;
      raised.writeInt16LE(raised.readInt16LE(y) + 1, y);
    }
    expect(() => unpack(raised)).toThrow(/Odlišný řez/);
  });
}

it('Havelská: obnoví všech 81 původních střech včetně pořadí vrcholů a obou pokračování', () => {
  const current = readPublishedIpr('public/data/ipr-3d/t_0_0.bin');
  const file = beforeD101(current).subarray(16, 16 + current.readUInt32LE(12));
  expect(createHash('sha256').update(file).digest('hex')).toBe('f27ddb10ba919f3ec6b68455d6d67d6b4e03e06bfceac441851a90454ccccc4a');
  const unpack = b => decodeIprTile(Uint8Array.from(b).buffer, 0, 0);
  const first = 16 + file.readUInt32LE(12);
  const block = file.subarray(16, first);
  const raw = expand(block);
  expect(compactIprBlock(raw).equals(block)).toBe(true);
  expect(createHash('sha256').update(raw).digest('hex')).toBe('282ca010c8217a0ce4c8fa709763d9d4887a67753d73705bd0c9eb175676763e');
  let last = 12;
  for (let i = 0; i < 81; i++) last += 6 + 6 * raw.readUInt16LE(last + 2) + 7 * raw.readUInt16LE(last + 4);
  expect(raw.readUInt16LE(last)).toBe(2513);
  let third = first;
  for (let i = 0; i < 2; i++) third += 10 + file.readUInt32LE(third + 6);
  expect(file.readUInt16LE(third)).toBe(2513);
  const prior = Buffer.concat([file.subarray(0, 16), raw.subarray(0, last), file.subarray(first, third)]);
  prior.writeUInt16LE(2, 10);
  prior.writeUInt32LE(last, 12);
  prior.writeUInt16LE(81, 26);
  expect(createHash('sha256').update(prior).digest('hex')).toBe('2bc4ebd58c2d816b1a7f0a86a2892a2d4e046ffa89345890dcc29068e71683c7');
  const roofs = unpack(file);
  expect(roofs.size).toBe(82);
  const extended = unpack(current);
  expect([...extended.keys()]).toEqual([...roofs.keys(), 2514, 2515, 2516, 2517, 2518, 2519, 2520, 2521, 2522, 2523, 2524, 2525, 2526, 2527, 2528, 2529, 2530, 2531, 2532, 2533, 2534]);
  expect(createHash('sha256').update(JSON.stringify(extended.get(2516))).digest('hex'))
    .toBe('abae03721315b8e2971af3cc9a9e8de7e9ef3d5c40de0c1608f7918db51c4571');
  for (const [slot, faces] of roofs) expect(extended.get(slot)).toEqual(faces);
  for (const [slot, faces] of unpack(prior)) expect(roofs.get(slot)).toEqual(faces);

  expect(() => unpack(block)).toThrow();
  const missing = Buffer.from(file.subarray(0, third));
  missing.writeUInt16LE(2, 10);
  expect(() => unpack(missing)).toThrow();
  const raised = Buffer.from(file), extra = third + 10;
  for (let i = 0; i < raised.readUInt16LE(extra + 14); i++) {
    const y = extra + 20 + i * 6;
    raised.writeInt16LE(raised.readInt16LE(y) + 1, y);
  }
  expect(() => unpack(raised)).toThrow(/Odlišný řez/);
  for (const change of [
    b => b.writeUInt16LE(2431, 28), b => b.writeUInt16LE(2512, third),
    b => b.writeInt16LE(1, third + 2), b => b.write('IPRB', 16),
    b => b.write('IPRC', third + 10), b => b.writeUInt32LE(0, third + 6),
  ]) {
    const bad = Buffer.from(file);
    change(bad);
    expect(() => unpack(bad)).toThrow();
  }
});

it('Národní: po oddělení slotu 383 obnoví původních 127 pozic i pořadí vrcholů', () => {
  const block = readPublishedIpr('public/data/ipr-3d/t_-1_1.bin');
  const raw = expand(block);
  let last = 12;
  for (let i = 0; i < 127; i++) {
    expect(raw.readUInt16LE(last)).toBe(256 + i);
    last += 6 + 6 * raw.readUInt16LE(last + 2) + 7 * raw.readUInt16LE(last + 4);
  }
  expect(raw.readUInt16LE(last)).toBe(383);
  const old = Buffer.from(raw.subarray(0, last));
  old.writeUInt16LE(127, 10);
  expect(createHash('sha256').update(old).digest('hex')).toBe('360df9ba269d5cefd9ffee2b402fbca9ee21fb1d83b071d5b0b3348aee7e79d8');
  const prior = compactIprBlock(old);
  expect(createHash('sha256').update(prior).digest('hex')).toBe('314d0b5fd0aad200cf14dc215c2d15baac2bc6c3c5e3b9acc27b19a3b6b68c42');
  const roofs = decodeIprTile(Uint8Array.from(block).buffer, -1, 1);
  roofs.delete(383);
  expect(roofs).toEqual(decodeIprTile(Uint8Array.from(prior).buffer, -1, 1));
  const objects = Array.from(roofs, ([slot, faces]) => ({ slot, faces }));
  expect(encodeTiles(objects, { compactAbove: 16384 })[0].bytes.equals(prior)).toBe(true);
});

it('Josefov: obnoví celý soubor D40 a odmítne záměnu, vnoření a nespojitost druhého řezu', () => {
  const file = beforeD85(readPublishedIpr('public/data/ipr-3d/t_-1_-1.bin'));
  const unpack = b => decodeIprTile(Uint8Array.from(b).buffer, -1, -1);
  const tile = unpack(file);
  expect(tile.size).toBe(72);
  const prior = beforeD61(file);
  expect(prior.length).toBe(26019);
  expect(tile.get(199)).toHaveLength(228);
  expect(() => unpack(prior)).toThrow();
  for (const change of [
    b => b.writeUInt16LE(198, prior.length),
    b => b.writeUInt16LE(172, prior.length + 2),
    b => b.writeUInt16LE(227, prior.length + 4),
    b => b.writeInt32LE(-1, prior.length + 6),
  ]) {
    const bad = Buffer.from(file);
    change(bad);
    expect(() => unpack(bad)).toThrow();
  }
  for (const [slot, faces] of unpack(beforeD55(file))) expect(tile.get(slot)).toEqual(faces);
  const east = 32 + file.readUInt32LE(28);
  const south = east + 10 + file.readUInt32LE(east + 6);
  const extra = south + 10;
  expect([file.readUInt16LE(south), file.readInt16LE(south + 2), file.readInt16LE(south + 4)]).toEqual([198, -1, 0]);
  for (const change of [
    b => b.writeUInt16LE(3, 26), b => b.writeUInt16LE(1, 26), b => b.writeUInt32LE(22538, 28),
    b => b.writeUInt16LE(197, south), b => b.writeUInt16LE(195, east), b => b.writeInt16LE(0, south + 2),
    b => b.writeInt16LE(-1, south + 4), b => b.writeUInt32LE(297, south + 6),
    b => b.write('IPRB', extra), b => b.write('IPRP', extra), b => b.write('IPRC', extra),
    b => b.writeUInt16LE(196, extra + 12), b => b.writeUInt16LE(2, extra + 10),
  ]) {
    const bad = Buffer.from(file);
    change(bad);
    expect(() => unpack(bad)).toThrow();
  }
  const raised = Buffer.from(file);
  for (let i = 0; i < raised.readUInt16LE(extra + 14); i++) {
    const y = extra + 20 + 6 * i;
    raised.writeInt16LE(raised.readInt16LE(y) + 1, y);
  }
  expect(() => unpack(raised)).toThrow(/Odlišný řez/);
});

it('U Zelené žáby: neúplný přesah ani jiná kóta v z = 0 nesmí projít', () => {
  let at = end;
  for (let i = 0; i < 4; i++) at += 10 + bytes.readUInt32LE(at + 6);
  expect(bytes.readUInt16LE(at)).toBe(4342);
  expect([bytes.readInt16LE(at + 2), bytes.readInt16LE(at + 4)]).toEqual([-1, -1]);
  expect(() => decode(bytes.subarray(0, at))).toThrow();
  const part = at + 10, count = bytes.readUInt16LE(part + 14);
  // Prvních devět bodů řezu je na krytině. Údaje komínů (druh 2)
  // se na rozhraní nekontrolují jako hrany střešních desek.
  expect(count).toBe(21);
  for (const i of [4, 5, 6, 7, 8, 9, 10, 11, 12]) {
    const p = part + 18 + i * 6;
    expect(bytes.readInt16LE(p + 4)).toBe(5000);
    const damaged = Buffer.from(bytes);
    damaged.writeInt16LE(bytes.readInt16LE(p + 2) + 1, p + 2);
    expect(() => decode(damaged)).toThrow(/řez/);
  }
});

it('Josefov D85: obnoví celý soubor v3 a odmítne záměnu formátu, tabulek i výšek', () => {
  const file = beforeD87(readPublishedIpr('public/data/ipr-3d/t_-1_-1.bin'));
  const unpack = b => decodeIprTile(Uint8Array.from(b).buffer, -1, -1);
  const current = unpack(file), prior = beforeD85(file);
  expect(current.size).toBe(73);
  expect(current.get(200)).toHaveLength(33);
  for (const [slot, faces] of unpack(prior)) expect(current.get(slot)).toEqual(faces);
  const start = 16 + file.readUInt32LE(12);
  const xz = start + 24, y = xz + 344 * 8, kind = y + 344 * 2, index = kind + 422;
  for (const change of [
    b => b.writeUInt16LE(3, 4), b => b.writeInt16LE(0, 6), b => b.writeInt16LE(0, 8),
    b => b.writeUInt16LE(3, 10), b => b.writeUInt32LE(0xffffffff, 12),
    b => b.writeUInt16LE(199, start + 18), b => b.writeUInt16LE(65535, start + 20),
    b => b.writeUInt16LE(34, start + 22), b => b.writeInt32LE(-1, xz),
    b => b.writeInt32LE(50000001, y - 4), b => b.writeUInt16LE(32768, kind - 2),
    b => b.writeUInt16LE(0, kind - 2), b => b.writeUInt8(3, kind),
    b => b.writeUInt8(29, b.length - 1), b => b.writeUInt8(b[index], index + 1),
    b => b.copy(b, index + 3, index, index + 3),
    b => { b.copy(b, xz + 8, xz, xz + 8); b.copy(b, y + 2, y, y + 2); },
  ]) {
    const bad = Buffer.from(file);
    change(bad);
    expect(() => unpack(bad)).toThrow(/IPRP/);
  }
  expect(() => unpack(file.subarray(0, -1))).toThrow(/IPRP/);
  expect(() => unpack(Buffer.concat([file, Buffer.alloc(1)]))).toThrow(/IPRP/);
  prior.writeUInt16LE(4, 4);
  expect(() => unpack(prior)).toThrow(/IPRP/);
  expect(() => decodeIprTile(Uint8Array.from(file).buffer, 0, -1)).toThrow(/IPRP/);
});
