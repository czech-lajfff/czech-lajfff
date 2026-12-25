import { stableRoof } from './iprStable.mjs';
import { expandIprBlock } from './iprCompactBlock.mjs';

// IPRP v5. Jediný vlastník uchovává obě strany z = 0. Sdílený
// průsečík udává hrana nosné desky, ne další zaokrouhlená souřadnice.
export const CUT_VERSION = 5;
export const cuts = [
  { tz: -1, slot: 201, vertices: 27, faces: 36, skin: 11, segments: 6, base: 23444 },
  { tz: 0, slot: 4344, vertices: 9, faces: 7, skin: 7, segments: 7, base: 28675 },
];

function check(ok) {
  if (!ok) throw new Error('Neplatný přesný řez IPRP.');
}

// Josefov má po D85 čtyři tabulky, celkem 344 vrcholů, ale jen 252
// různých XZ. Reference jsou vždy uvnitř jedné střechy. Výstup má
// rozložení sloupců v4 v pořadí prvního použití, bez dalšího obalu.
function expandPositions(data, start) {
  const size = 28612, count = 344, unique = 252;
  const xy = start + 24, refs = xy + unique * 8, rest = refs + count;
  check(data.byteLength === size - (count - unique) * 8 + count);
  const bytes = new Uint8Array(size);
  const input = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  bytes.set(input.subarray(0, xy));
  bytes.set(input.subarray(rest), xy + count * 8);
  const out = new DataView(bytes.buffer);
  let at = xy, pos = xy, ref = refs;
  function delta() {
    check(at < refs);
    const v = data.getUint32(at, true);
    at += 4;
    return (v >>> 1) ^ -(v & 1);
  }
  for (const n of [79, 63, 173, 29]) {
    const table = [], seen = new Set();
    let x = 0, z = 0;
    for (let i = 0; i < n; i++) {
      const j = data.getUint8(ref++);
      if (j === 255) {
        x += delta();
        z += delta();
        check(x >= 0 && x <= 50000000 && z >= 0 && z <= 50000000);
        table.push([x, z]);
        seen.add(x + ',' + z);
      } else check(j < table.length);
      const [a, b] = table[j === 255 ? table.length - 1 : j];
      out.setInt32(pos, a, true);
      out.setInt32(pos + 4, b, true);
      pos += 8;
    }
    check(seen.size === table.length);
  }
  check(at === refs);
  return out;
}

// Pro každý směr bereme průsečík od stejného konce. Obě poloviny
// odkazují na jedinou původní trojici, takže malé odřezky nevstupují
// samostatně do testu sklonu. Zachováme orientaci i pořadí líců.
export function cutProfile(faces, north) {
  const edges = [];
  for (const { points, kind } of faces) {
    const line = [];
    for (let i = 0; i < 3; i++) {
      const a = points[i], b = points[(i + 1) % 3];
      if ((a[2] < 0) === (b[2] < 0)) continue;
      const [p, q] = a[2] < 0 ? [a, b] : [b, a];
      const t = -p[2] / (q[2] - p[2]);
      line[(a[2] < 0) === north ? 0 : 1] = [p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1]), 0];
    }
    if (line.length) {
      check(kind === 1 && line.length === 2 && (north ? line[0][0] > line[1][0] : line[0][0] < line[1][0]));
      edges.push(line);
    }
  }
  edges.sort((a, b) => north ? b[0][0] - a[0][0] : a[0][0] - b[0][0]);
  for (let i = 1; i < edges.length; i++) {
    check(edges[i - 1][1].every((v, j) => v === edges[i][0][j]));
  }
  return edges;
}

export function readCut(data, tx, tz) {
  const spec = cuts.find(c => c.tz === tz);
  check(tx === -1 && spec && data.getUint32(12, true) === spec.base);
  const { slot, vertices: nv, faces: nt, segments } = spec;
  const start = data.byteLength - 10 - nv * 10 - nt * 4;
  check(start === (tz === -1 ? 28220 : 31015));
  const local = new DataView(data.buffer, data.byteOffset, start);
  const faces = readBlock(data, start, { ...spec, tx, x: tx, z: -1 - tz, units: 100000 }, 1000);
  check(faces.filter(f => f.kind === 1).length === spec.skin && cutProfile(faces, true).length === segments);
  return { local: tz === -1 ? expandPositions(local, 16 + spec.base) : local, slot, faces };
}

// IPRP v6. Po poslední místní tabulce následují bloky jako ve v5,
// jeden na přesah. Celé trojice zůstávají u vlastníka. Z opačné strany
// se nic nestahuje. Y je v dm, měřítko XZ určuje ověřená sada.
export const CROSSING_VERSION = 6;
export const crossings = [
  { tx: -4, tz: -1, base: 20890, slot: 4536, x: -3, z: -1, units: 1000, vertices: 30, faces: 32, segments: 5 },
  { tx: -4, tz: -1, base: 20890, slot: 4537, x: -3, z: -1, units: 1000, vertices: 8, faces: 6, segments: 3 },
  { tx: -3, tz: -1, base: 19101, slot: 3905, x: -3, z: 0, units: 1000, vertices: 32, faces: 33, segments: 6 },
  { tx: -3, tz: 0, base: 23357, slot: 4030, x: -3, z: -1, units: 1000, vertices: 27, faces: 25, segments: 2 },
  { tx: 0, tz: 1, base: 22515, slot: 1232, x: 0, z: 0, units: 1000, vertices: 40, faces: 34, segments: 3 },
  { tx: 0, tz: 1, base: 22515, slot: 1233, x: -1, z: 1, units: 1000, vertices: 10, faces: 8, segments: 3 },
  { tx: 0, tz: 2, base: 15124, slot: 1581, x: 0, z: 1, units: 1000, vertices: 16, faces: 14, segments: 2 },
  { tx: 1, tz: -1, base: 26024, slot: 2388, x: 1, z: -2, units: 1000, vertices: 10, faces: 8, segments: 3 },
  { tx: 1, tz: -1, base: 26024, slot: 2389, x: 1, z: -2, units: 1000, vertices: 21, faces: 17, segments: 4 },
  { tx: 1, tz: -1, base: 26024, slot: 2390, x: 1, z: -2, units: 1000, vertices: 15, faces: 12, segments: 3 },
  { tx: 1, tz: -1, base: 26024, slot: 2391, x: 0, z: -1, units: 1000, vertices: 9, faces: 7, segments: 5 },
  { tx: 1, tz: -1, base: 26024, slot: 2392, x: 1, z: -2, units: 10000, vertices: 38, faces: 32, segments: 6 },
  { tx: 1, tz: 0, base: 20199, slot: 1324, x: 0, z: 0, units: 1000, vertices: 33, faces: 29, segments: 4 },
];

// Další sada používá stejný blok. U místního domu všechny indexy
// zůstávají v prvním proudu. Verze rozlišuje i ztrátu celého bloku.
export const EAVES_VERSION = 7;
export const eaves = [
  { tx: 0, tz: 1, base: 23203, version: 6, slot: 1234, x: 0, z: 1, units: 1000, vertices: 44, faces: 34, segments: 0 },
  { tx: 1, tz: -1, base: 27308, version: 6, slot: 2393, x: 1, z: 0, units: 1000, vertices: 28, faces: 22, segments: 3 },
  { tx: 0, tz: 0, base: 24970, version: 3, slot: 2517, x: 0, z: 0, units: 1000, vertices: 34, faces: 31, segments: 0 },
];

export function readEaves(data, tx, tz) {
  const spec = eaves.find(c => c.tx === tx && c.tz === tz);
  check(spec && data.byteLength === spec.base + 10 + spec.vertices * 10 + spec.faces * 4);
  const local = new DataView(data.buffer, data.byteOffset, spec.base);
  const block = new DataView(data.buffer, data.byteOffset + spec.base, data.byteLength - spec.base);
  return { local, version: spec.version, slot: spec.slot, faces: readBlock(block, 0, spec, 10) };
}

// D97. Další uzavřená sada za původním souborem. U místních sítí
// nad 85 líců určuje délku jediného proudu přímo počet trojúhelníků.
export const PAIRED_VERSION = 8;
export const paired = [
  { tx: -4, tz: -1, base: 21442, version: 6, slot: 4538, x: -4, z: -1, units: 1000, vertices: 100, faces: 111, segments: 0 },
  { tx: -1, tz: 2, base: 14985, version: 1, slot: 2854, x: -1, z: 1, units: 1000, vertices: 75, faces: 76, segments: 14 },
  { tx: 0, tz: 1, base: 23789, version: 7, slot: 1235, x: 0, z: 1, units: 1000, vertices: 39, faces: 37, segments: 0 },
  { tx: 0, tz: 2, base: 15350, version: 6, slot: 1582, x: 0, z: 2, units: 1000, vertices: 65, faces: 65, segments: 0 },
  { tx: 0, tz: 2, base: 15350, version: 6, slot: 1583, x: 0, z: 2, units: 1000, vertices: 83, faces: 75, segments: 0 },
  { tx: 0, tz: 2, base: 15350, version: 6, slot: 1584, x: 0, z: 2, units: 10000, vertices: 90, faces: 80, segments: 0 },
];

// D98. Stejné proudy jako D97, přesnost kót je pevná pro každý slot.
// Dřívější bloky se nadále čtou s decimetrovými kótami.
export const MESH_VERSION = 9;
export const meshes = [
  { tx: -2, tz: 1, base: 4894, version: 1, slot: 653, x: -1, z: 1, units: 1000, heightScale: 10, vertices: 69, faces: 70, segments: 1 },
  { tx: -4, tz: -1, base: 22896, version: 8, slot: 4539, x: -4, z: -1, units: 1000, heightScale: 10, vertices: 63, faces: 73, segments: 0 },
  { tx: 0, tz: 2, base: 18640, version: 8, slot: 1585, x: 0, z: 2, units: 1000, heightScale: 10, vertices: 64, faces: 55, segments: 0 },
  { tx: 0, tz: 2, base: 18640, version: 8, slot: 1586, x: 0, z: 1, units: 1000, heightScale: 10, vertices: 100, faces: 88, segments: 15 },
  { tx: 0, tz: 2, base: 18640, version: 8, slot: 1587, x: 1, z: 2, units: 1000, heightScale: 10, vertices: 22, faces: 22, segments: 9 },
  { tx: 1, tz: -1, base: 27686, version: 7, slot: 2394, x: 1, z: -1, units: 1000, heightScale: 10, vertices: 42, faces: 42, segments: 0 },
  { tx: 1, tz: -1, base: 27686, version: 7, slot: 2395, x: 1, z: -2, units: 1000, heightScale: 10, vertices: 13, faces: 12, segments: 3 },
  { tx: 0, tz: 1, base: 24337, version: 8, slot: 1236, x: 0, z: 1, units: 1000, heightScale: 100, vertices: 45, faces: 47, segments: 0 },
  { tx: 0, tz: 1, base: 24337, version: 8, slot: 1237, x: 0, z: 1, units: 1000, heightScale: 100, vertices: 59, faces: 65, segments: 0 },
  { tx: 0, tz: 1, base: 24337, version: 8, slot: 1238, x: 0, z: 1, units: 1000, heightScale: 100, vertices: 84, faces: 91, segments: 0 },
  { tx: 0, tz: 1, base: 24337, version: 8, slot: 1239, x: 0, z: 1, units: 1000, heightScale: 100, vertices: 61, faces: 61, segments: 0 },
  { tx: -3, tz: 1, base: 8586, version: 1, slot: 422, x: -2, z: 1, units: 1000, heightScale: 100, vertices: 26, faces: 25, segments: 9 },
  { tx: -4, tz: -1, base: 22896, version: 8, slot: 4540, x: -4, z: -1, units: 1000, heightScale: 10, vertices: 70, faces: 77, segments: 0 },
  { tx: -3, tz: -1, base: 19563, version: 6, slot: 3906, countAway: true, x: -3, z: 0, units: 1000, heightScale: 10, vertices: 69, faces: 94, segments: 9 },
  { tx: -3, tz: -1, base: 19563, version: 6, slot: 3907, x: -3, z: -1, units: 1000, heightScale: 10, vertices: 18, faces: 16, segments: 0 },
  { tx: -3, tz: 0, base: 23737, version: 6, slot: 4031, x: -3, z: 0, units: 1000, heightScale: 1000, vertices: 33, faces: 43, segments: 0 },
  { tx: -5, tz: 0, base: 5071, version: 1, slot: 4629, x: -5, z: -1, units: 100000, heightScale: 1000,
    vertices: 63, faces: 94, segments: 17, stable: 34686709, rings: 75418, mixed: true, heightPage: 3 },
  { tx: -2, tz: -2, base: 2578, version: 1, slot: 1037, x: -2, z: -2, units: 10000, heightPage: 1, heightScale: 1000,
    vertices: 30, faces: 33, segments: 0, stable: 28701196, rings: 63576, mixed: true },
  { tx: -2, tz: -2, base: 2578, version: 1, slot: 1038, x: -2, z: -2, units: 10000, heightPage: 1, heightScale: 1000,
    vertices: 53, faces: 64, segments: 0, stable: 28701197, rings: 63338, mixed: true },
  { tx: -2, tz: -2, base: 2578, version: 1, slot: 1039, x: -2, z: -2, units: 100000, heightPage: 1, heightScale: 1000,
    vertices: 37, faces: 45, segments: 0, stable: 28701198, rings: 63408, mixed: true },
  { tx: -2, tz: -2, base: 2578, version: 1, slot: 1040, x: -2, z: -2, units: 10000, heightPage: 1, heightScale: 1000,
    vertices: 23, faces: 25, segments: 0, stable: 28701201, rings: 63435, mixed: true },
];

// IPRP v10. Po rozbalení je prefix po bajtech původní IPRP. U tří
// plných místních bloků IPRC měníme pouze proud indexů, ne pořadí bodů.
// První použití dalšího vrcholu má značku 255, jinak je v bajtu pozice
// v seznamu naposledy použitých vrcholů. Každý dům začíná znovu.
export const BUDGET_VERSION = 10;

export function recodeIndices(data, tx, tz, encode, surface = false) {
  const block = surface && tx === 0 && tz === 0 ? [32, 21168, 82]
    : surface && tx === 0 && tz === 1 ? [32, 17082, 72]
    : tx === -1 && tz === -1 ? [32, 23016, 69]
    : tx === -1 && tz === 0 ? [32, 27764, 118]
    : tx === 1 && tz === -1 ? [16, 17752, 69] : undefined;
  if (!block) return;
  const [offset, length, count] = block;
  check(offset + length <= data.byteLength && data.getUint32(offset - 4, true) === length);
  const view = new DataView(data.buffer, data.byteOffset + offset, length);
  check(view.getUint32(0) === 0x49505243 && view.getUint16(4, true) === (encode ? 1 : 2) &&
    view.getInt16(6, true) === tx && view.getInt16(8, true) === tz && view.getUint16(10, true) === count);
  const end = 12 + count * 6;
  let at = end, refs = 0;
  for (let p = 12; p < end; p += 6) {
    const nv = view.getUint16(p + 2, true), nt = view.getUint16(p + 4, true);
    check(nv >= 3 && nv <= 255 && nt > 0);
    at += nv * 6 + nt;
    refs += nt * 3;
  }
  check(at + refs === length);
  for (let p = 12; p < end; p += 6) {
    const nv = view.getUint16(p + 2, true), nt = view.getUint16(p + 4, true);
    const order = Uint8Array.from({ length: nv }, (_, i) => i);
    let next = 0;
    for (let j = 0; j < nt * 3; j++, at++) {
      const code = view.getUint8(at);
      const id = encode ? code : code === 255 ? next : order[code];
      check(id < nv);
      const rank = order.indexOf(id);
      const packed = id === next ? 255 : rank;
      check(encode || packed === code);
      view.setUint8(at, encode ? packed : id);
      order.copyWithin(1, 0, rank);
      order[0] = id;
      next = Math.max(next, id + 1);
    }
  }
  view.setUint16(4, encode ? 2 : 1, true);
}

export const additions = [
  { tx: -3, tz: -1, base: 20893, version: 9, slot: 3908, x: -3, z: -1, units: 100, heightScale: 10, vertices: 27, faces: 30, segments: 0 },
  { tx: -1, tz: -1, base: 28644, version: 5, slot: 202, x: -1, z: -1, units: 100, heightScale: 10, vertices: 14, faces: 13, segments: 0 },
  { tx: -1, tz: -1, base: 28644, version: 5, slot: 203, x: -1, z: 0, units: 100, heightScale: 10, vertices: 11, faces: 10, segments: 5 },
  { tx: -1, tz: -1, base: 28644, version: 5, slot: 204, x: -1, z: -1, units: 100, heightScale: 10, vertices: 15, faces: 15, segments: 0 },
  { tx: -1, tz: -1, base: 28644, version: 5, slot: 205, x: -1, z: -1, units: 100, heightScale: 10, vertices: 17, faces: 18, segments: 0 },
  { tx: -1, tz: -1, base: 28644, version: 5, slot: 206, x: -1, z: -1, units: 100, heightScale: 10, vertices: 20, faces: 22, segments: 0 },
  { tx: 1, tz: -1, base: 28472, version: 9, slot: 2396, x: 1, z: -1, units: 100, heightScale: 10, vertices: 32, faces: 24, segments: 0 },
  { tx: 1, tz: -1, base: 28472, version: 9, slot: 2397, x: 1, z: -1, units: 100, heightScale: 10, vertices: 91, faces: 75, segments: 0 },
  { tx: 1, tz: -1, base: 28472, version: 9, slot: 2398, x: 1, z: -1, units: 1000, heightScale: 10, vertices: 73, faces: 84, segments: 0 },
  { tx: -3, tz: 0, base: 24249, version: 9, slot: 4032, x: -3, z: 0, units: 1000, heightScale: 10, vertices: 47, faces: 56, segments: 0 },
  { tx: -3, tz: 0, base: 24249, version: 9, slot: 4033, x: -3, z: 0, units: 100, heightScale: 10, vertices: 59, faces: 74, segments: 0 },
  { tx: -2, tz: 0, base: 16426, version: 3, slot: 4129, x: -2, z: 0, units: 100, heightScale: 100, vertices: 32, faces: 43, segments: 0 },
  { tx: -2, tz: 0, base: 16426, version: 3, slot: 4130, x: -2, z: 0, units: 100, heightScale: 10, vertices: 41, faces: 58, segments: 0 },
  { tx: -1, tz: 0, base: 31143, version: 5, slot: 4345, x: -1, z: -1, units: 100, heightScale: 10, vertices: 18, faces: 17, segments: 1 },
  { tx: -1, tz: 0, base: 31143, version: 5, slot: 4346, x: -1, z: 0, units: 100, heightScale: 10, vertices: 34, faces: 43, segments: 0 },
  { tx: -1, tz: 0, base: 31143, version: 5, slot: 4347, x: -1, z: 0, units: 100, heightScale: 10, vertices: 69, faces: 64, segments: 0 },
  { tx: 0, tz: 0, base: 25444, version: 7, slot: 2518, x: 0, z: 0, units: 100, heightScale: 10, vertices: 47, faces: 42, segments: 0 },
  { tx: 0, tz: 0, base: 25444, version: 7, slot: 2519, x: 0, z: 0, units: 100, heightScale: 10, vertices: 66, faces: 61, segments: 0 },
  { tx: 0, tz: 0, base: 25444, version: 7, slot: 2520, x: 0, z: 0, units: 1000, heightScale: 10, vertices: 57, faces: 63, segments: 0 },
  { tx: 0, tz: 0, base: 25444, version: 7, slot: 2521, x: 0, z: 0, units: 100, heightScale: 10, vertices: 97, faces: 93, segments: 0 },
  { tx: 1, tz: 0, base: 20655, version: 6, slot: 1325, x: 1, z: 0, units: 100, heightScale: 10, vertices: 64, faces: 81, segments: 0 },
  { tx: 1, tz: 0, base: 20655, version: 6, slot: 1326, x: 1, z: 0, units: 10000, heightScale: 100, vertices: 57, faces: 63, segments: 0 },
  { tx: 1, tz: 0, base: 20655, version: 6, slot: 1327, x: 1, z: 0, units: 100, heightScale: 100, vertices: 72, faces: 68, segments: 0 },
  { tx: 1, tz: 0, base: 20655, version: 6, slot: 1328, x: 1, z: 0, units: 100, heightScale: 100, vertices: 113, faces: 147, segments: 0 },
  { tx: 1, tz: 1, base: 19149, version: 3, slot: 1443, x: 1, z: 1, units: 100, heightScale: 100, vertices: 45, faces: 48, segments: 0 },
];

// v11: délky v záhlaví patří rozbalenému základu. Na vstupu
// smí být pouze zde určený místní blok, žádné vnořené soubory.
export function surfacePrefix(local, tx, tz) {
  if (tx === -4 && tz === -1) {
    check(local.getUint32(12, true) === 14563);
    const inner = expandIprBlock(new DataView(local.buffer, local.byteOffset + 16, 11248));
    check(inner.byteLength === 14563);
    const old = new Uint8Array(local.byteLength - 11248 + inner.byteLength);
    old.set(new Uint8Array(local.buffer, local.byteOffset, 16));
    old.set(new Uint8Array(inner.buffer), 16);
    old.set(new Uint8Array(local.buffer, local.byteOffset + 11264, local.byteLength - 11264), 16 + inner.byteLength);
    return new DataView(old.buffer);
  }
  if (tx === 0 && (tz === 0 || tz === 1)) {
    const old = new DataView(local.buffer.slice(local.byteOffset, local.byteOffset + local.byteLength));
    recodeIndices(old, tx, tz, false, true);
    return old;
  }
  return local;
}

export const SURFACE_VERSION = 11;
export const patches = [
  { tx: -5, tz: -1, base: 9538, version: 3, slot: 803, x: -5, z: -1, units: 1000, heightScale: 10, vertices: 120, faces: 148, segments: 0 },
  { tx: -4, tz: -1, base: 21531, version: 9, slot: 4541, x: -4, z: -1, units: 1000, heightScale: 100, vertices: 60, faces: 71, segments: 0 },
  { tx: 0, tz: 0, base: 29190, version: 10, slot: 2522, x: 0, z: 0, units: 1000, heightScale: 100, vertices: 93, faces: 97, segments: 0 },
  { tx: -3, tz: 1, base: 8956, version: 9, slot: 423, x: -2, z: 1, units: 1000, heightScale: 10, vertices: 42, faces: 51, segments: 16 },
  { tx: 1, tz: 1, base: 19801, version: 10, slot: 1444, x: 1, z: 1, units: 1000, heightScale: 10, vertices: 60, faces: 65, segments: 0 },
  { tx: 0, tz: 1, base: 27923, version: 9, slot: 1240, x: 0, z: 1, units: 1000, heightScale: 10, vertices: 24, faces: 19, segments: 0 },
  { tx: 0, tz: 1, base: 27923, version: 9, slot: 1241, x: 0, z: 1, units: 1000, heightScale: 10, vertices: 41, faces: 38, segments: 0 },
  { tx: -2, tz: 0, base: 17580, version: 10, slot: 4131, x: -1, z: 0, units: 1000, heightScale: 10, vertices: 89, faces: 89, countAway: true, segments: 3 },
  { tx: 1, tz: 1, base: 19801, version: 10, slot: 1445, x: 1, z: 1, units: 1000, heightScale: 10, vertices: 68, faces: 58, segments: 0 },
];

export const localRoofs = [
  { tx: 1, tz: 1, base: 21593, version: 11, slot: 1446, x: 1, z: 1, units: 100000, heightScale: 1000,
    vertices: 65, faces: 78, segments: 0, stable: 31777120, rings: 90486, mixed: true },
  { tx: 0, tz: 1, base: 28821, version: 11, slot: 1242, x: 0, z: 0, units: 100000, heightScale: 1000,
    vertices: 184, faces: 212, segments: 21, countAway: true, wideCut: true, stable: 88192, rings: 88815, mixed: true },
  { tx: -3, tz: 1, base: 9590, version: 11, slot: 424, x: -3, z: 0, units: 1000, heightScale: 1000, vertices: 128, faces: 173, countAway: true, segments: 10 },
  { tx: -3, tz: 1, base: 9590, version: 11, slot: 425, x: -3, z: 0, units: 1000, heightScale: 1000, vertices: 20, faces: 19, segments: 7 },
  { tx: -4, tz: 0, base: 8963, version: 3, slot: 1817, x: -3, z: 0, units: 1000, heightScale: 500, vertices: 25, faces: 34, segments: 6 },
  { tx: -4, tz: -1, base: 22425, version: 11, slot: 4542, x: -4, z: -1, units: 5000, heightScale: 1000, vertices: 54, faces: 69, segments: 0 },
  { tx: -4, tz: -1, base: 22425, version: 11, slot: 4543, x: -4, z: -1, units: 100000, heightScale: 1000, vertices: 41, faces: 65, segments: 0, stable: 31616969 },
  { tx: -5, tz: -1, base: 11340, version: 11, slot: 804, x: -5, z: -1, units: 1000, heightScale: 500, vertices: 94, faces: 113, segments: 0 },
  { tx: -5, tz: -1, base: 11340, version: 11, slot: 805, x: -5, z: -1, units: 100000, heightScale: 1000,
    vertices: 360, faces: 506, segments: 0, stable: 142234, rings: 74323, mixed: true, dense: true },
  { tx: -1, tz: -1, base: 29776, version: 10, slot: 207, x: -1, z: 0, units: 100, heightScale: 10, vertices: 20, faces: 19, segments: 7, patch: true },
  { tx: -1, tz: -1, base: 29776, version: 10, slot: 208, x: -1, z: -1, units: 100, heightScale: 10, vertices: 48, faces: 62, segments: 0 },
  { tx: -1, tz: -1, base: 29776, version: 10, slot: 209, x: -1, z: -1, units: 100, heightScale: 10, vertices: 71, faces: 79, segments: 0 },
  { tx: -1, tz: -1, base: 29776, version: 10, slot: 210, x: -1, z: -1, units: 1000, heightScale: 10, vertices: 76, faces: 73, segments: 0 },
  { tx: -1, tz: 0, base: 32879, version: 10, slot: 4348, x: -1, z: 0, units: 100, heightScale: 10, vertices: 67, faces: 60, segments: 0, patch: true },
  { tx: -1, tz: 0, base: 32879, version: 10, slot: 4349, x: -1, z: 0, units: 100, heightScale: 10, vertices: 89, faces: 69, segments: 0 },
  { tx: 0, tz: 0, base: 30518, version: 11, slot: 2523, x: 0, z: 0, units: 1000, heightScale: 10, vertices: 79, faces: 96, segments: 0 },
  { tx: 0, tz: 0, base: 30518, version: 11, slot: 2524, x: 0, z: 0, units: 1000, heightScale: 1000, vertices: 172, faces: 217, segments: 0 },
  { tx: 1, tz: -1, base: 31194, version: 10, slot: 2399, x: 1, z: -1, units: 100, heightScale: 10, vertices: 115, faces: 118, segments: 0 },
  { tx: 1, tz: -1, base: 31194, version: 10, slot: 2400, x: 1, z: -1, units: 100, heightScale: 10, vertices: 31, faces: 23, segments: 0 },
  { tx: 1, tz: -1, base: 31194, version: 10, slot: 2401, x: 1, z: -1, units: 100, heightScale: 10, vertices: 60, faces: 54, segments: 0, patch: true },
  { tx: 1, tz: -1, base: 31194, version: 10, slot: 2402, x: 1, z: -1, units: 1000, heightScale: 100, vertices: 93, faces: 113, segments: 0, contract: true },
  { tx: -3, tz: -1, base: 21293, version: 10, slot: 3909, x: -3, z: -1, units: 100, heightScale: 800, vertices: 90, faces: 118, segments: 0 },
  { tx: -3, tz: -1, base: 21293, version: 10, slot: 3910, x: -3, z: -1, units: 10000, heightScale: 1000, vertices: 149, faces: 176, segments: 0 },
  { tx: -3, tz: -1, base: 21293, version: 10, slot: 3911, x: -3, z: -1, units: 1000, heightScale: 100, vertices: 65, faces: 74, segments: 0, contract: true },
  { tx: -3, tz: -1, base: 21293, version: 10, slot: 3912, x: -3, z: -1, units: 100000, heightScale: 1000, vertices: 88, faces: 93, segments: 0, stable: 4440724 },
  { tx: -3, tz: -1, base: 21293, version: 10, slot: 3913, x: -3, z: -1, units: 100000, heightScale: 1000, vertices: 158, faces: 222, segments: 0, stable: 74162, rings: 75106 },
  { tx: -3, tz: 0, base: 25849, version: 10, slot: 4034, x: -3, z: 0, units: 10000, heightScale: 10, vertices: 67, faces: 105, segments: 0, fan: true },
  { tx: -3, tz: 0, base: 25849, version: 10, slot: 4035, x: -3, z: 0, units: 100, heightScale: 10, vertices: 107, faces: 133, segments: 0, patch: true },
  { tx: -3, tz: 0, base: 25849, version: 10, slot: 4036, x: -3, z: 0, units: 1000, heightScale: 100, vertices: 87, faces: 114, segments: 0 },
  { tx: -3, tz: 0, base: 25849, version: 10, slot: 4037, x: -3, z: 0, units: 1000, heightScale: 1000, vertices: 31, faces: 36, segments: 0, patch: true },
  { tx: -3, tz: 0, base: 25849, version: 10, slot: 4038, x: -3, z: 0, units: 100000, heightScale: 1000, vertices: 76, faces: 121, segments: 0, stable: 30325783, rings: 79700 },
  { tx: 0, tz: 0, base: 30518, version: 11, slot: 2525, x: 0, z: 0, units: 100, heightScale: 10, vertices: 124, faces: 126, segments: 0 },
  { tx: 1, tz: 0, base: 25191, version: 10, slot: 1329, x: 1, z: 0, units: 1000, heightScale: 100, vertices: 130, faces: 146, segments: 0, patch: true },
  { tx: 1, tz: 0, base: 25191, version: 10, slot: 1330, x: 1, z: 0, units: 1000, heightScale: 100, vertices: 71, faces: 96, segments: 0, fan: true },
  { tx: -1, tz: -1, base: 29776, version: 10, slot: 211, x: -1, z: -1, units: 1000, heightScale: 100, vertices: 100, faces: 126, segments: 0, shared: true },
  { tx: -1, tz: -1, base: 29776, version: 10, slot: 212, x: -1, z: -1, units: 100, heightScale: 100, vertices: 91, faces: 126, segments: 0, patch: true, shared: true },
  { tx: -1, tz: -1, base: 29776, version: 10, slot: 213, x: -1, z: -1, units: 100, heightScale: 10, vertices: 94, faces: 88, segments: 0, shared: true },
  { tx: 0, tz: 0, base: 30518, version: 11, slot: 2526, x: 0, z: 0, units: 1000, heightScale: 100, vertices: 179, faces: 202, segments: 0, shared: true },
  { tx: 0, tz: 0, base: 30518, version: 11, slot: 2527, x: 0, z: 0, units: 100, heightScale: 100, vertices: 73, faces: 105, segments: 0, shared: true },
  { tx: -1, tz: -1, base: 29776, version: 10, slot: 214, x: -1, z: -1, units: 100000, heightScale: 1000,
    vertices: 86, faces: 109, segments: 0, stable: 27820478, rings: 78373, mixed: true, dense: true },
  { tx: 0, tz: 0, base: 30518, version: 11, slot: 2528, x: 0, z: 0, units: 100000, heightScale: 1000,
    vertices: 83, faces: 85, segments: 0, stable: 5117185, rings: 81453, mixed: true, dense: true },
  { tx: 0, tz: 0, base: 30518, version: 11, slot: 2529, x: 0, z: 0, units: 100000, heightScale: 1000,
    vertices: 65, faces: 74, segments: 0, stable: 173673094, rings: 81662, mixed: true, dense: true },
  { tx: -3, tz: -1, base: 21293, version: 10, slot: 3914, x: -3, z: -1, units: 100000, heightScale: 1000,
    vertices: 57, faces: 85, segments: 0, stable: 73472, rings: 73879, mixed: true },
  { tx: -3, tz: 0, base: 25849, version: 10, slot: 4039, x: -3, z: 0, units: 100000, heightScale: 1000,
    vertices: 29, faces: 24, segments: 0, stable: 29169102, rings: 78665, mixed: true },
  { tx: -1, tz: -1, base: 29776, version: 10, slot: 215, x: -1, z: 0, units: 100000, heightScale: 1000,
    vertices: 38, faces: 44, segments: 13, stable: 67242, rings: 79009, mixed: true },
  { tx: 1, tz: -1, base: 31194, version: 10, slot: 2403, x: 1, z: -1, units: 100000, heightScale: 1000,
    vertices: 58, faces: 49, segments: 0, stable: 179172296, rings: 76682, mixed: true, dense: true },
  { tx: 1, tz: -1, base: 31194, version: 10, slot: 2404, x: 1, z: -1, units: 1000, heightScale: 1000, vertices: 9, faces: 7, segments: 0 },
  { tx: 1, tz: -1, base: 31194, version: 10, slot: 2405, x: 1, z: -1, units: 1000, heightScale: 1000, vertices: 10, faces: 9, segments: 0 },
  { tx: -2, tz: -1, base: 12840, version: 3, slot: 4385, x: -2, z: -1, units: 100000, heightScale: 1000,
    vertices: 42, faces: 38, segments: 0, stable: 30872470, rings: 78084, mixed: true },
  { tx: -2, tz: -1, base: 12840, version: 3, slot: 4386, x: -2, z: -1, units: 100000, heightScale: 1000,
    vertices: 18, faces: 14, segments: 0, stable: 30765096, rings: 72934, mixed: true },
  { tx: -2, tz: 0, base: 18836, version: 11, slot: 4132, x: -2, z: 0, units: 100000, heightScale: 1000,
    vertices: 50, faces: 42, segments: 0, stable: 36975861, rings: 84674, mixed: true },
  { tx: -3, tz: -1, base: 21293, version: 10, slot: 3915, x: -3, z: -1, units: 100000, heightScale: 1000,
    vertices: 62, faces: 75, segments: 0, stable: 29112562, rings: 76178, mixed: true },
  { tx: 0, tz: 0, base: 30518, version: 11, slot: 2530, x: 0, z: -1, units: 100000, heightScale: 1000,
    vertices: 23, faces: 25, segments: 2, stable: 173673013, rings: 80508, mixed: true, prediction: true },
  { tx: -1, tz: -1, base: 29776, version: 10, slot: 216, x: -1, z: -1, units: 100000, heightScale: 1000,
    vertices: 61, faces: 66, segments: 0, stable: 27820691, rings: 79042, mixed: true, prediction: true },
  { tx: 1, tz: 0, base: 25191, version: 10, slot: 1331, x: 1, z: 0, units: 100000, heightScale: 1000,
    vertices: 39, faces: 30, segments: 0, stable: 30751773, rings: 83363, mixed: true },
  { tx: -3, tz: 0, base: 25849, version: 10, slot: 4040, x: -3, z: 0, units: 100000, heightScale: 1000,
    vertices: 41, faces: 43, segments: 0, stable: 29169206, rings: 78754, mixed: true },
  { tx: -3, tz: -1, base: 21293, version: 10, slot: 3916, x: -3, z: -1, units: 100000, heightScale: 1000,
    vertices: 46, faces: 51, segments: 0, stable: 77397, rings: 74747, mixed: true },
  { tx: 0, tz: 1, base: 28821, version: 11, slot: 1243, x: 0, z: 1, units: 100000, heightScale: 1000,
    vertices: 67, faces: 69, segments: 0, stable: 31516049, rings: 93156, mixed: true },
  { tx: 2, tz: -2, base: 2771, version: 3, slot: 3075, x: 1, z: -2, units: 100000, heightScale: 1000,
    vertices: 54, faces: 59, segments: 5, stable: 179173605, rings: 73504, mixed: true },
  { tx: 2, tz: -2, base: 2771, version: 3, slot: 3076, x: 2, z: -1, units: 100000, heightScale: 1000,
    vertices: 54, faces: 40, segments: 10, stable: 2122812, rings: 73920, mixed: true },
  { tx: 0, tz: 0, base: 30518, version: 11, slot: 2531, x: 0, z: 0, units: 100000, heightScale: 1000,
    vertices: 48, faces: 67, segments: 0, stable: 173673110, rings: 80937, mixed: true, prediction: true, context: true },
  { tx: -3, tz: 0, base: 25849, version: 10, slot: 4041, x: -3, z: 0, units: 100000, heightScale: 1000,
    vertices: 73, faces: 88, segments: 0, stable: 29169152, rings: 79431, mixed: true },
  { tx: 1, tz: 0, base: 25191, version: 10, slot: 1332, x: 1, z: 1, units: 100000, heightScale: 1000,
    vertices: 90, faces: 130, segments: 5, countAway: true, stable: 30774546, rings: 89466, mixed: true },
  { tx: -3, tz: 0, base: 25849, version: 10, slot: 4042, x: -3, z: 0, units: 100000, heightScale: 1000,
    vertices: 86, faces: 124, segments: 0, stable: 29169107, rings: 78725, mixed: true },
  { tx: -2, tz: 0, base: 18836, version: 11, slot: 4133, x: -2, z: 0, units: 100000, heightScale: 1000,
    vertices: 12, faces: 10, segments: 0, stable: 30872480, rings: 78427, mixed: true },
  { tx: -2, tz: 0, base: 18836, version: 11, slot: 4134, x: -2, z: 0, units: 100000, heightScale: 1000,
    vertices: 7, faces: 5, segments: 0, stable: 36975860, rings: 84785, mixed: true },
  { tx: -3, tz: -1, base: 21293, version: 10, slot: 3917, x: -3, z: -1, units: 100000, heightScale: 1000,
    vertices: 62, faces: 61, segments: 0, stable: 5651348, rings: 76697, mixed: true },
  { tx: 1, tz: 0, base: 25191, version: 10, slot: 1333, x: 1, z: 0, units: 100000, heightScale: 1000,
    vertices: 42, faces: 55, segments: 0, stable: 30094064, rings: 86269, mixed: true },
  { tx: -1, tz: -1, base: 29776, version: 10, slot: 217, x: 0, z: -1, units: 1000, heightScale: 1000,
    vertices: 56, faces: 61, segments: 1, stable: 37052876, rings: 73233, mixed: true, prediction: true, context: true, topology: true },
  { tx: -3, tz: 0, base: 25849, version: 10, slot: 4043, x: -3, z: 0, units: 100000, heightScale: 1000,
    vertices: 20, faces: 17, segments: 0, stable: 30790254, rings: 80672, mixed: true },
  { tx: 1, tz: 0, base: 25191, version: 10, slot: 1334, x: 1, z: 0, units: 100000, heightScale: 1000,
    vertices: 98, faces: 120, segments: 0, stable: 30751767, rings: 83647, mixed: true },
  { tx: -1, tz: -1, base: 29776, version: 10, slot: 218, x: -1, z: -1, units: 100000, heightScale: 1000,
    vertices: 82, faces: 104, segments: 0, stable: 141898348, rings: 72919, mixed: true, prediction: true, context: true, topology: true, ordered: true },
  { tx: -1, tz: -1, base: 29776, version: 10, slot: 219, x: -1, z: -1, units: 100000, heightScale: 1000,
    vertices: 85, faces: 100, segments: 0, stable: 30825681, rings: 77531, mixed: true, lattice: true },
  { tx: -1, tz: -1, base: 29776, version: 10, slot: 220, x: -1, z: -1, units: 100000, heightScale: 1000,
    vertices: 94, faces: 123, segments: 0, stable: 30123528, rings: 77199, mixed: true, lattice: true, columnGrid: true },
  { tx: -1, tz: -1, base: 29776, version: 10, slot: 221, x: -1, z: -1, units: 100000, heightScale: 1000,
    vertices: 29, faces: 24, segments: 0, stable: 27820693, rings: 79284, mixed: true, lattice: true, opposite: true },
  { tx: 0, tz: 0, base: 30518, version: 11, slot: 2532, x: 0, z: 0, units: 100000, heightScale: 1000,
    vertices: 67, faces: 74, segments: 0, stable: 173673227, rings: 81035, mixed: true, topology: true, ordered: true, lattice: true },
  { tx: 0, tz: 0, base: 30518, version: 11, slot: 2533, x: 0, z: 0, units: 100000, heightScale: 1000,
    vertices: 75, faces: 63, segments: 0, stable: 927257805, rings: 82976, mixed: true, topology: true, ordered: true, lattice: true },
  { tx: 0, tz: 0, base: 30518, version: 11, slot: 2534, x: 0, z: 0, units: 100000, heightScale: 1000,
    vertices: 57, faces: 85, segments: 0, stable: 585128463, shell: 83800, topology: true, ordered: true, lattice: true, factor: true },
  { tx: -3, tz: 0, base: 25849, version: 10, slot: 4044, x: -3, z: 0, units: 100000, heightScale: 1000,
    vertices: 21, faces: 23, segments: 0, stable: 5651356, rings: 78142, mixed: true },
  { tx: -3, tz: 0, base: 25849, version: 10, slot: 4045, x: -3, z: 0, units: 100000, heightScale: 1000,
    vertices: 47, faces: 41, segments: 0, stable: 69196, rings: 78189, mixed: true },
  { tx: -3, tz: 0, base: 25849, version: 10, slot: 4046, x: -3, z: 0, units: 100000, heightScale: 1000,
    vertices: 31, faces: 28, segments: 0, stable: 30325707, rings: 77905, mixed: true },
  { tx: -3, tz: -1, base: 21293, version: 10, slot: 3918, x: -3, z: 0, units: 100000, heightScale: 1000,
    vertices: 80, faces: 115, segments: 7, stable: 86058, rings: 77194, mixed: true },
];

export function readCrossings(data, tx, tz, blocks = crossings) {
  const specs = blocks.filter(c => c.tx === tx && c.tz === tz);
  const sizes = specs.map(c => 10 + c.vertices * 10 + c.faces * 4);
  const start = data.byteLength - sizes.reduce((a, b) => a + b, 0);
  check(specs.length && start === specs[0].base);
  const local = new DataView(data.buffer, data.byteOffset, start);
  let offset = start;
  const entries = specs.map((spec, i) => {
    const block = new DataView(data.buffer, data.byteOffset + offset, sizes[i]);
    offset += sizes[i];
    return [spec.slot, readBlock(block, 0, spec, spec.heightScale ?? 10)];
  });
  return { local, entries, version: specs[0].version };
}

export function readBlock(data, start, spec, heightScale) {
  const { slot, vertices: nv, faces: nt, segments, tx, tz, units } = spec;
  const axis = tx === spec.x ? 2 : 0;
  let mixed = 0;
  let at = start;
  check(data.getUint16(at, true) === slot && data.getInt16(at + 2, true) === spec.x &&
    data.getInt16(at + 4, true) === spec.z);
  const extendedBlock = spec.dense;
  if (extendedBlock) check(!segments && spec.x === tx && spec.z === tz &&
    data.getUint16(at + 6, true) === nv && data.getUint16(at + 8, true) === nt);
  else check(data.getUint8(at + 6) === nv && data.getUint8(at + 7) === nt && data.getUint8(at + 8) === segments);
  let count = extendedBlock ? (3 * nt > 255 ? 0 : 3 * nt) : data.getUint8(at + 9);
  // D123. Když jsou oba proudy delší než 255, počet odvodíme
  // z masek. Délka tabulky je pevná, každý odkaz níže kontrolujeme i v XYZ.
  if (spec.wideCut) {
    check(count === 0 && segments && spec.countAway);
    const flags = at + 10 + 10 * nv;
    for (let i = 0; i < nt; i++) {
      const mask = data.getUint8(flags + i);
      count += (mask & 1) + ((mask >> 1) & 1) + ((mask >> 2) & 1);
    }
    check(count > 255);
  }
  // U dlouhého bloku s přesahem nese poslední bajt počet odkazů
  // za hranicí. Shodu s maskami ověří oba konce proudů a poloha XYZ.
  const reverseCount = spec.countAway;
  const extended = !segments && 3 * nt > 255;
  if (extended) check(count === 0);
  const home = reverseCount ? 3 * nt - count : extended ? 3 * nt : count;
  if (reverseCount) check(home > 255);
  at += 10;
  const points = [], seen = new Set();
  for (let i = 0; i < nv; i++, at += extendedBlock ? 12 : 10) {
    const x = data.getInt32(at, true), z = data.getInt32(at + 4, true);
    const y = extendedBlock ? data.getInt32(at + 8, true) : localRoofs.includes(spec) ? data.getUint16(at + 8, true) : data.getInt16(at + 8, true);
    const width = 500 * units;
    const a = Math.floor(x / width), b = Math.floor(z / width);
    check(((a === tx && b === tz) || (a === spec.x && b === spec.z)) &&
      x % width !== 0 && z % width !== 0 && y > 0);
    seen.add([x, y, z].join());
    // D133. Vyšší polohy mohou použít další pásmo kladného i16.
    // Celý blok sdílí počátek, výsledné absolutní kóty ověřuje stableRoof.
    points.push([x / units, (y + (spec.heightPage ?? 0) * 32768) / heightScale, z / units]);
  }
  check(seen.size === nv && home > 0 && (segments ? home < nt * 3 : home === nt * 3));
  const faces = [], used = new Set();
  seen.clear();
  let here = at + nt, away = here + home * (extendedBlock ? 2 : 1);
  for (let i = 0; i < nt; i++) {
    const flags = data.getUint8(at++), kind = flags >> 3;
    check(kind === 1 || kind === 2);
    if ((flags & 7) !== 0 && (flags & 7) !== 7) mixed++;
    const ids = [1, 2, 4].map(bit => {
      const extra = Boolean(flags & bit);
      check(extendedBlock ? !extra : extra ? away < data.byteLength : here < start + 10 + nv * 10 + nt + home);
      const id = extendedBlock ? data.getUint16(here, true) : data.getUint8(extra ? away++ : here++);
      if (extendedBlock) here += 2;
      check(id < nv && (Math.floor(points[id][axis] / 500) !== (axis === 2 ? tz : tx)) === extra);
      used.add(id);
      return id;
    });
    check(new Set(ids).size === 3);
    const triangle = ids.map(j => points[j]);
    if (kind === 1) {
      // Sklon ověříme na celé desce ještě před osazením. Krátká
      // protilehlá část přesahu sama o sobě není další deska.
      const [a, b, c] = triangle;
      if (!spec.stable) check((b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]) <= -.02);
    }
    faces.push({ kind, points: triangle });
    seen.add(ids.sort((a, b) => a - b).join());
  }
  if (extendedBlock) check(here === away);
  check(away === data.byteLength && seen.size === nt && used.size === nv);
  if (spec.stable) check(stableRoof(spec.stable, faces));
  check(mixed === segments && faces.some(f => f.kind === 1));
  return faces;
}
