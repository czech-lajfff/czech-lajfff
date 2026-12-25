import { LOCAL_VERSION, SHARED_VERSION, DENSE_VERSION, PREDICT_VERSION, CONTEXT_VERSION, TOPOLOGY_VERSION, ORDERED_VERSION, LATTICE_VERSION, FACTOR_VERSION, COLUMN_GRID_VERSION, OPPOSITE_VERSION, localLayer } from './iprLocal.mjs';
import { expandIprBlock } from './iprCompactBlock.mjs';
import { CUT_VERSION, readCut, CROSSING_VERSION, readCrossings, EAVES_VERSION, readEaves, PAIRED_VERSION, paired, MESH_VERSION, meshes, BUDGET_VERSION, additions, recodeIndices, SURFACE_VERSION, patches, localRoofs, readBlock, surfacePrefix } from './iprPreciseCut.mjs';
import { TILE_SIZE } from './worldCodec.mjs';

// IPRP: celý dosavadní IPR3/IPRB v1 (u Týna a Josefova IPRC v1, u Klárova IPRB v2), potom přesné místní objekty.
// XZ i32 po 0,01 mm od rohu, Y dál i16 v dm. Žádné odkazy do sousedů.
// Otisk v katalogu chrání celý soubor včetně původních přesahů.
export const PRECISE_MAGIC = 0x49505250;
// Rozlišit i verzi obalu: čtečka IPRB v2 smí uvnitř přijmout jen v1,
// a proto nemůže zaměnit IPRP za starší místní část.
export const PRECISE_VERSION = 3;
export const COLUMN_VERSION = 4;
export const PRECISE_XZ = 100000;
export const preciseSlots = [
  { tx: 0, tz: 0, slot: 2514, vertices: 35, triangles: 31 },
  { tx: 2, tz: 0, slot: 2694, vertices: 77, triangles: 101 },
  { tx: 1, tz: -1, slot: 2366, vertices: 47, triangles: 53 },
  { tx: 1, tz: -1, slot: 2367, vertices: 21, triangles: 23 },
  { tx: 1, tz: -1, slot: 2368, vertices: 38, triangles: 32 },
  { tx: 1, tz: 1, slot: 1437, vertices: 34, triangles: 30 },
  { tx: -5, tz: -1, slot: 801, vertices: 10, triangles: 7 },
  { tx: -4, tz: 0, slot: 1816, vertices: 24, triangles: 18 },
  { tx: 0, tz: 1, slot: 1224, vertices: 11, triangles: 9 },
  { tx: 0, tz: 1, slot: 1225, vertices: 24, triangles: 24 },
  { tx: 0, tz: 1, slot: 1226, vertices: 21, triangles: 24 },
  { tx: -1, tz: 0, slot: 4338, vertices: 31, triangles: 29 },
  { tx: -1, tz: 0, slot: 4339, vertices: 43, triangles: 47 },
  { tx: -1, tz: 0, slot: 4340, vertices: 31, triangles: 45 },
  { tx: -1, tz: 0, slot: 4341, vertices: 20, triangles: 29 },
  { tx: 0, tz: -1, slot: 637, vertices: 40, triangles: 56 },
  { tx: 0, tz: -1, slot: 638, vertices: 60, triangles: 71 },
  { tx: -1, tz: -1, slot: 195, vertices: 79, triangles: 95 },
  { tx: -1, tz: -1, slot: 196, vertices: 63, triangles: 66 },
  { tx: -1, tz: -1, slot: 199, vertices: 173, triangles: 228 },
  { tx: -1, tz: -1, slot: 200, vertices: 29, triangles: 33, millimetres: true },
  { tx: -2, tz: -1, slot: 4381, vertices: 18, triangles: 18 },
  { tx: -3, tz: 0, slot: 4027, vertices: 94, triangles: 149 },
  { tx: -4, tz: -1, slot: 4526, vertices: 37, triangles: 45 },
  { tx: -3, tz: -1, slot: 3903, vertices: 62, triangles: 87 },
  { tx: -4, tz: -1, slot: 4530, vertices: 57, triangles: 64, d91: true },
  { tx: -2, tz: -1, slot: 4382, vertices: 35, triangles: 45, d91: true },
  { tx: -3, tz: 0, slot: 4029, vertices: 15, triangles: 15, d91: true },
  { tx: -2, tz: 0, slot: 4127, vertices: 41, triangles: 55, d91: true },
  { tx: -2, tz: 0, slot: 4128, vertices: 42, triangles: 43, d91: true },
  { tx: 0, tz: 0, slot: 2515, vertices: 89, triangles: 101, d91: true },
  { tx: 0, tz: 1, slot: 1227, vertices: 34, triangles: 30, d91: true },
  { tx: 0, tz: 1, slot: 1228, vertices: 33, triangles: 29, d91: true },
  { tx: 1, tz: -1, slot: 2376, vertices: 36, triangles: 32, d91: true },
  { tx: 1, tz: -1, slot: 2377, vertices: 32, triangles: 24, d91: true },
  { tx: 1, tz: -1, slot: 2378, vertices: 22, triangles: 14, d91: true },
  { tx: 1, tz: -1, slot: 2379, vertices: 42, triangles: 38, d91: true },
  { tx: 1, tz: 0, slot: 1315, vertices: 38, triangles: 46, d91: true },
  { tx: 1, tz: 0, slot: 1316, vertices: 40, triangles: 35, d91: true },
  { tx: 1, tz: 0, slot: 1317, vertices: 34, triangles: 40, d91: true },
  { tx: 1, tz: 0, slot: 1318, vertices: 39, triangles: 39, d91: true },
  { tx: 1, tz: 0, slot: 1319, vertices: 108, triangles: 108, d91: true },
  { tx: 1, tz: 1, slot: 1440, vertices: 48, triangles: 54, d91: true },
  { tx: -4, tz: -1, slot: 4531, vertices: 61, triangles: 69, d92: true },
  { tx: 1, tz: -1, slot: 2380, vertices: 29, triangles: 27, d92: true },
  { tx: 1, tz: -1, slot: 2381, vertices: 25, triangles: 29, d92: true },
  { tx: 1, tz: -1, slot: 2382, vertices: 50, triangles: 47, d92: true },
  { tx: 1, tz: -1, slot: 2383, vertices: 14, triangles: 16, d92: true },
  { tx: 1, tz: -1, slot: 2384, vertices: 16, triangles: 12, d92: true },
  { tx: 1, tz: -1, slot: 2385, vertices: 25, triangles: 25, d92: true },
  { tx: 1, tz: 0, slot: 1320, vertices: 58, triangles: 52, d92: true },
  { tx: 1, tz: 0, slot: 1321, vertices: 42, triangles: 39, d92: true },
  { tx: 1, tz: 0, slot: 1322, vertices: 52, triangles: 46, d92: true },
  { tx: 0, tz: 1, slot: 1229, vertices: 52, triangles: 67, d92: true },
  { tx: 0, tz: 1, slot: 1230, vertices: 61, triangles: 60, d92: true },
  { tx: 0, tz: 1, slot: 1231, vertices: 44, triangles: 45, d92: true },
  { tx: -4, tz: -1, slot: 4532, vertices: 33, triangles: 39, d93: true },
  { tx: -4, tz: -1, slot: 4533, vertices: 44, triangles: 43, d93: true },
  { tx: -4, tz: -1, slot: 4534, vertices: 111, triangles: 118, d93: true },
  { tx: -4, tz: -1, slot: 4535, vertices: 13, triangles: 9, d93: true },
  { tx: -2, tz: -1, slot: 4383, vertices: 26, triangles: 26, d93: true },
  { tx: -2, tz: -1, slot: 4384, vertices: 65, triangles: 84, d109: true },
  { tx: 0, tz: 0, slot: 2516, vertices: 76, triangles: 77, d93: true },
  { tx: 1, tz: -1, slot: 2386, vertices: 48, triangles: 53, d93: true },
  { tx: 1, tz: -1, slot: 2387, vertices: 44, triangles: 43, d93: true },
  { tx: 1, tz: 0, slot: 1323, vertices: 38, triangles: 40, d93: true },
  { tx: 1, tz: 1, slot: 1441, vertices: 25, triangles: 23, d93: true },
  { tx: 1, tz: 1, slot: 1442, vertices: 75, triangles: 75, d93: true },
  { tx: 2, tz: -2, slot: 3074, vertices: 58, triangles: 75, d93: true },
  { tx: 2, tz: 0, slot: 2695, vertices: 45, triangles: 60, d93: true },
  { tx: 2, tz: 0, slot: 2696, vertices: 29, triangles: 31, d93: true },
];

function need(ok) {
  if (!ok) throw new Error('Neplatná nebo neúplná místní střecha IPRP.');
}

// IPRP v4 Josefov. Původní IPRB včetně pokračování je beze změny.
// Za ním společné proudy hlaviček, dvojic XZ, výšek, druhů a indexů.
// Jejich velikost určuje pevný seznam místních střech, nikoli délky ze sítě.
function columns(data, start, specs) {
  const vertices = specs.reduce((sum, p) => sum + p.vertices, 0);
  const triangles = specs.reduce((sum, p) => sum + p.triangles, 0);
  const xz = start + 6 * specs.length;
  const y = xz + 8 * vertices, kind = y + 2 * vertices, index = kind + triangles;
  need(index + 3 * triangles === data.byteLength);
  return { xz, y, kind, index };
}

export function decodePreciseTile(data, tx, tz, readBase, limit) {
  need(data.byteLength >= 16 && data.getUint32(0) === PRECISE_MAGIC);
  let outer = data.getUint16(4, true);
  let local;
  if (outer === LOCAL_VERSION || outer === SHARED_VERSION || outer === DENSE_VERSION || outer === PREDICT_VERSION || outer === CONTEXT_VERSION || outer === TOPOLOGY_VERSION || outer === ORDERED_VERSION || outer === LATTICE_VERSION || outer === FACTOR_VERSION || outer === COLUMN_GRID_VERSION || outer === OPPOSITE_VERSION) {
    const specs = localRoofs.filter(c => c.tx === tx && c.tz === tz);
    need(specs.length);
    const { old, blocks } = localLayer(data, specs);
    local = { entries: specs.map((s, i) => [s.slot, readBlock(blocks[i], 0, s, s.heightScale)]) };
    data = old;
    outer = data.getUint16(4, true);
  }
  const patch = outer === SURFACE_VERSION && readCrossings(data, tx, tz, patches);
  if (patch) {
    data = surfacePrefix(patch.local, tx, tz);
    outer = patch.version;
  }
  const extra = outer === BUDGET_VERSION && readCrossings(data, tx, tz, additions);
  if (extra) {
    // Měníme pouze kopii ověřeného prefixu. Stejná data se mohou znovu
    // použít při pozdním načtení druhého LOD.
    data = new DataView(data.buffer.slice(data.byteOffset, data.byteOffset + extra.local.byteLength));
    recodeIndices(data, tx, tz, false);
    outer = extra.version;
  }
  const mesh = outer === MESH_VERSION && readCrossings(data, tx, tz, meshes);
  if (mesh) data = mesh.local;
  const previous = mesh ? mesh.version : outer;
  const joined = previous === PAIRED_VERSION && readCrossings(data, tx, tz, paired);
  if (joined) data = joined.local;
  const prior = joined ? joined.version : previous;
  const last = prior === EAVES_VERSION && readEaves(data, tx, tz);
  const version = last ? last.version : prior;
  if (last) data = last.local;
  const cut = version === CUT_VERSION && readCut(data, tx, tz);
  const crossing = version === CROSSING_VERSION && readCrossings(data, tx, tz);
  if (cut || crossing) data = (cut || crossing).local;
  // Žitná měla pouze IPRB, bez přesných místních tabulek.
  const bare = (mesh && mesh.version === 1) || (crossing && tx === 0 && tz === 2) || (joined && tx === -1 && tz === 2);
  const compact = version === COLUMN_VERSION || (cut && tz === -1);
  need((compact ? tx === -1 && tz === -1 && data.getUint32(12, true) === 23444 : version === PRECISE_VERSION || cut || crossing || bare) &&
    data.getInt16(6, true) === tx && data.getInt16(8, true) === tz);
  const size = data.getUint32(12, true);
  let at = 16 + size;
  const baseVersion = tx === -2 && tz === -1 ? 2 : 1;
  need(size >= 12 && (bare ? at === data.byteLength : at < data.byteLength) && data.getUint16(20, true) === baseVersion);
  // D92 ukládá jen místní IPR3 ve sloupcích IPRC. Přílohy IPRB se nemění.
  let base = data.buffer.slice(data.byteOffset + 16, data.byteOffset + at);
  const split = tx === 0 && tz === 1;
  const packed = split ? base.byteLength === 17635 : tx === 1 && tz === -1 && base.byteLength === 17752;
  if (packed) {
    const header = new DataView(base);
    if (split) need(header.getUint32(12, true) === 17082);
    const block = split ? new DataView(base, 16, 17082) : header;
    const count = split ? 72 : 69;
    need(block.getUint16(10, true) === count);
    // V Truhlářské jsou 2366–2368 zařazeny až v přesné části.
    for (let i = 0; i < count; i++) {
      need(block.getUint16(12 + i * 6, true) === (split ? 1152 : i < 62 ? 2304 : 2307) + i);
    }
    const local = expandIprBlock(block);
    need(local.byteLength === (split ? 21816 : 22876));
    if (split) {
      const restored = new Uint8Array(22369);
      restored.set(new Uint8Array(base, 0, 16));
      new DataView(restored.buffer).setUint32(12, local.byteLength, true);
      restored.set(new Uint8Array(local.buffer), 16);
      restored.set(new Uint8Array(base, 16 + 17082), 16 + local.byteLength);
      base = restored.buffer;
    } else base = local.buffer;
  }
  const result = readBase(base, tx, tz);
  // Historické základy D39 a D40 nemají jižní přesah 198 ani novější místní 199.
  let expected = preciseSlots.filter(p => p.tx === tx && p.tz === tz &&
    (!p.millimetres || compact) && (p.slot !== 199 || result.has(198)))
    .sort((a, b) => a.slot - b.slot);
  if (data.getUint16(10, true) < expected.length) expected = expected.filter(p => !p.d109);
  if (data.getUint16(10, true) < expected.length) expected = expected.filter(p => !p.d93);
  if (data.getUint16(10, true) < expected.length) expected = expected.filter(p => !p.d92);
  // D91 připojuje místní střechy za úplnou starší sadu, bez změny formátu.
  if (data.getUint16(10, true) < expected.length) expected = expected.filter(p => !p.d91);
  if (split || (tx === 1 && tz === -1)) need(packed === expected.some(p => p.d92));
  need((expected.length || bare) && data.getUint16(10, true) === expected.length && result.size + expected.length <= limit);
  for (const faces of result.values()) need(faces.some(f => f.kind === 1) && !faces.some(f => f.kind === 3));

  const streams = compact && columns(data, at, expected);
  for (const { slot, vertices: nv, triangles: nt, millimetres } of expected) {
    need(!result.has(slot) && (streams || at + 6 + nv * 10 + nt * 7 <= data.byteLength) &&
      data.getUint16(at, true) === slot && data.getUint16(at + 2, true) === nv && data.getUint16(at + 4, true) === nt);
    at += 6;
    const vertices = [], seen = new Set(), used = new Set();
    for (let i = 0; i < nv; i++) {
      const x = data.getInt32(streams ? streams.xz : at, true);
      const y = data.getInt16(streams ? streams.y : at + 4, true);
      const z = data.getInt32(streams ? streams.xz + 4 : at + 6, true);
      if (streams) { streams.xz += 8; streams.y += 2; }
      else at += 10;
      if (millimetres) need(y > 0);
      need(x >= 0 && x <= TILE_SIZE * PRECISE_XZ && z >= 0 && z <= TILE_SIZE * PRECISE_XZ);
      vertices.push([tx * TILE_SIZE + x / PRECISE_XZ, y / (millimetres ? 1000 : 10), tz * TILE_SIZE + z / PRECISE_XZ]);
      seen.add([x, y, z].join());
    }
    need(seen.size === nv);
    seen.clear();
    const faces = [];
    for (let i = 0; i < nt; i++) {
      const a = streams ? data.getUint8(streams.index++) : data.getUint16(at, true);
      const b = streams ? data.getUint8(streams.index++) : data.getUint16(at + 2, true);
      const c = streams ? data.getUint8(streams.index++) : data.getUint16(at + 4, true);
      const kind = data.getUint8(streams ? streams.kind++ : at + 6);
      if (!streams) at += 7;
      need(a < nv && b < nv && c < nv && a !== b && b !== c && a !== c && (kind === 1 || kind === 2));
      used.add(a).add(b).add(c);
      seen.add([a, b, c].sort((u, v) => u - v).join());
      faces.push({ kind, points: [vertices[a], vertices[b], vertices[c]] });
    }
    need(used.size === nv && seen.size === nt && faces.some(f => f.kind === 1));
    result.set(slot, faces);
  }
  need((streams ? streams.index : at) === data.byteLength);
  if (cut) {
    const first = tz === -1 ? 128 : 4224;
    if (tz === 0) need(result.has(18) && result.has(19));
    need(result.size < limit && result.size === cut.slot - first + (tz === 0 ? 2 : 0));
    for (let slot = first; slot < cut.slot; slot++) need(result.has(slot));
    result.set(cut.slot, cut.faces);
  }
  if (crossing) for (const [slot, faces] of crossing.entries) {
    need(!result.has(slot) && result.size < limit);
    result.set(slot, faces);
  }
  if (joined) for (const [slot, faces] of joined.entries) {
    need(!result.has(slot) && result.size < limit);
    result.set(slot, faces);
  }
  if (mesh) for (const [slot, faces] of mesh.entries) {
    need(!result.has(slot) && result.size < limit);
    result.set(slot, faces);
  }
  if (last) {
    need(!result.has(last.slot) && result.size < limit);
    result.set(last.slot, last.faces);
  }
  for (const layer of [extra, patch, local]) if (layer) for (const [slot, faces] of layer.entries) {
    need(!result.has(slot) && result.size < limit);
    result.set(slot, faces);
  }
  return new Map([...result].sort(([a], [b]) => a - b));
}
