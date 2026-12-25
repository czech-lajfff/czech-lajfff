import { beforeD40 } from '../lib/ipr-before-d40.mjs';
import { readPublishedIpr } from '../lib/ipr-published.mjs';
import { gzipSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { bindIprBuildingTile, decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { PRECISE_MAGIC } from '../../src/data/iprPreciseRoof.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';

const size = bytes => gzipSync(bytes, { level: 9 }).length;
const decode = tile => decodeIprTile(Uint8Array.from(tile.bytes).buffer, tile.tx, tile.tz);

function house(slot) {
  const x = slot * 10;
  const a = [x, 12, -9], b = [x + 5, 12, -9], c = [x + 5, 12, -2], d = [x, 12, -2];
  const peak = [x + 2, 15, -5];
  return { slot, faces: [
    { kind: 1, points: [a, peak, b] }, { kind: 1, points: [b, peak, c] },
    { kind: 1, points: [peak, d, c] }, { kind: 2, points: [d, peak, a] },
  ] };
}

it('přemapuje sdílené vrcholy jen v objektu, zachová pořadí, orientaci, druhy ploch i vazby', () => {
  const objects = Array.from({ length: 10 }, (_, i) => house(i + 1));
  objects[4].faces[0].points = [...objects[4].faces[0].points].reverse();
  const [original] = encodeTiles(objects);
  const options = { compactAbove: size(original.bytes) - 1 };
  const [compact] = encodeTiles(objects, options);
  expect(size(compact.bytes)).toBeLessThan(size(original.bytes));
  expect(encodeTiles([...objects].reverse(), options)).toEqual([compact]);
  const before = decode(original), after = decode(compact);
  expect(compact.bytes.length).toBe(original.bytes.length);
  expect([...after]).toEqual([...before]);
  const links = objects.map(({ slot }) => ({ slot, id: slot + 100 }));
  const approved = new Map(links.map(({ slot, id }) => [slot, id]));
  const bound = bindIprBuildingTile(after, approved, links);
  for (const { slot, id } of links) expect(bound.get(id)).toEqual(before.get(slot));
});

it('bez volby i přesně na mezi zachová původní bajty a pořadí prvního výskytu', () => {
  const objects = [house(1)];
  const [original] = encodeTiles(objects);
  expect(original.bytes.toString('hex')).toBe(
    '4950523301000000ffff0100010005000400640078002e13780096005613960078002e13960078007413640078007413' +
    '00000100020001020001000300010100040003000104000100000002');
  expect(encodeTiles(objects, { compactAbove: size(original.bytes) })).toEqual([original]);
});

// Ověříme i kontrolní převod bez SHP. První výskyt v plochách obnoví
// původní číslování a nové kódování musí vrátit přesně vydaný soubor.
it.each([[-1, -1], [-1, 1], [0, -1]])('IPR3 %i/%i zachová plochy i vydané pořadí napříč zlib', (tx, tz) => {
  const current = readPublishedIpr(`public/data/ipr-3d/t_${tx}_${tz}.bin`);
  const bytes = tz === -1 ? beforeD40(current) : current;
  const original = decode({ bytes, tx, tz });
  const objects = tile => Array.from(tile, ([slot, faces]) => ({ slot, faces }));
  // IPRP vyžaduje připnutý kompaktní základ. Nezhuštěné pořadí proto
  // zkoušíme na samotném základu, vydaný soubor vždy i s přesnými střechami.
  const wrapped = bytes.readUInt32BE() === PRECISE_MAGIC;
  const base = wrapped ? bytes.subarray(16, 16 + bytes.readUInt32LE(12)) : bytes;
  const standard = wrapped ? decode({ bytes: base, tx, tz }) : original;
  const rows = objects(standard);
  const [plain] = encodeTiles(rows);
  expect(plain.bytes.equals(base)).toBe(false);
  expect(decode(plain)).toEqual(standard);
  const options = { compactAbove: 16 * 1024 };
  if (wrapped) expect(encodeTiles(rows, options)[0].bytes.equals(base)).toBe(true);
  const [packed] = encodeTiles(objects(original), options);
  expect(packed.bytes.equals(bytes)).toBe(true);
  expect(decode(packed)).toEqual(original);
  expect(size(bytes)).toBeLessThanOrEqual(16 * 1024);
});
