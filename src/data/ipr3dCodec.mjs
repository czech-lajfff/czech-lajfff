import { expandIprBlock, IPRC_MAGIC, standaloneIprRange } from './iprCompactBlock.mjs';
import { PRECISE_MAGIC, decodePreciseTile } from './iprPreciseRoof.mjs';
import { CORNER_VERSION, decodeCornerTile } from './iprCornerRoofs.mjs';
import { TILE_SIZE } from './worldCodec.mjs';
import { APPEND_MAGIC, APPEND_PACKED_VERSION, APPEND_VERSION, appendedSlots, expandAppendBody } from './iprAppend.mjs';
import { unpackIprFile } from './iprPack.mjs';

export const IPR3_MAGIC = 0x49505233;
export const IPR3_VERSION = 1;
export const IPR3_QUANTIZATION = 10;
export const IPR3_MAX_OBJECTS = 128;
const IPR3_TILE_UNITS = TILE_SIZE * IPR3_QUANTIZATION;

// IPRB v1: místní IPR3 v1 (případně jako IPRC) a nejvýše osm pokračování, vždy jediný soused
// pro daný místní slot. Vnější SHA-256 v katalogu chrání celý soubor najednou.
export const IPR_BORDER_MAGIC = 0x49505242;
export const IPR_MAX_FRAGMENTS = 8;

// Vydaný soubor může být v přenosovém obalu IPRZ (iprPack.mjs). Rozbalí se jen jednou
// na nejvyšší úrovni, vnitřní vrstvy obal nepřijmou. Hra ověřuje otisk až nad rozbalenými
// bajty (ipr3d.ts) a dekóduje tytéž bajty.
export function decodeIprTile(bytes, tx, tz) {
  return decodeLayers(unpackIprFile(bytes), tx, tz);
}

function decodeLayers(bytes, tx, tz) {
  const data = new DataView(bytes);
  if (data.byteLength >= 4 && data.getUint32(0) === APPEND_MAGIC) {
    return decodeAppendedTile(data, tx, tz);
  }
  if (data.byteLength >= 4 && data.getUint32(0) === IPRC_MAGIC) {
    return decodeCompactTile(data, tx, tz);
  }
  if (data.byteLength >= 4 && data.getUint32(0) === PRECISE_MAGIC) {
    const readBase = tx === -2 && tz === -1 ? decodeKlarovBase :
      tz === -1 && (tx === 0 || tx === -1) ? decodeIssuedCompactBase : decodeBaseTile;
    return decodePreciseTile(data, tx, tz, readBase, IPR3_MAX_OBJECTS);
  }
  if (data.byteLength >= 16 && data.getUint32(0) === IPR_BORDER_MAGIC && data.getUint16(4, true) === CORNER_VERSION) {
    return decodeCornerTile(data, tx, tz, decodeBaseTile, IPR3_MAX_OBJECTS, IPR_MAX_FRAGMENTS);
  }
  return decodeBaseTile(bytes, tx, tz);
}

// IPRA v1 a v2 (iprAppend.mjs): dosavadní soubor dekódovaný beze změny, za ním
// nové sloty dlaždice v IPR3 v1 (v2 v proudech). Staré sloty se nesmějí přepsat.
function decodeAppendedTile(data, tx, tz) {
  const expected = appendedSlots(tx, tz), version = data.byteLength >= 16 && data.getUint16(4, true);
  if (!expected || (version !== APPEND_VERSION && version !== APPEND_PACKED_VERSION) ||
      data.getInt16(6, true) !== tx || data.getInt16(8, true) !== tz || data.getUint16(10, true) !== expected.length) {
    throw new Error('Neplatná hlavička IPRA.');
  }
  const end = 16 + data.getUint32(12, true);
  if (end + (version === APPEND_VERSION ? 12 : 5) > data.byteLength) throw new Error('Neúplná vrstva IPRA.');
  const prior = data.buffer.slice(data.byteOffset + 16, data.byteOffset + end);
  if (new DataView(prior).getUint32(0) === APPEND_MAGIC) throw new Error('Vnořená vrstva IPRA.');
  const result = decodeLayers(prior, tx, tz);
  const body = new DataView(data.buffer, data.byteOffset + end, data.byteLength - end);
  const added = decodeV1(version === APPEND_VERSION ? body : expandAppendBody(body, tx, tz, expected.length), tx, tz);
  const slots = [...added.keys()];
  if (slots.length !== expected.length || slots.some((slot, i) => slot !== expected[i])) throw new Error('Cizí slot vrstvy IPRA.');
  for (const [slot, faces] of added) {
    if (result.has(slot) || !faces.some(f => f.kind === 1) || faces.some(f => f.kind === 3)) throw new Error('Neplatná střecha IPRA.');
    result.set(slot, faces);
  }
  if (result.size > IPR3_MAX_OBJECTS) throw new Error('Překročen počet objektů IPRA.');
  return result;
}

function decodeCompactTile(data, tx, tz) {
  const range = standaloneIprRange(tx, tz);
  if (!range) throw new Error('Samostatný IPRC mimo schválenou dlaždici.');
  const tile = decodeV1(expandIprBlock(data), tx, tz);
  if (!tile.has(range.first) || [...tile.keys()].some(s => s < range.first || s >= range.first + IPR3_MAX_OBJECTS)) {
    throw new Error('Cizí slot samostatného IPRC.');
  }
  return tile;
}

// Týn a Josefov v IPRP v3. Za dvěma přesnými místními sloty
// smějí navazovat jen vydané přesahy, pokračování jsou vždy IPR3.
function decodeIssuedCompactBase(bytes, tx, tz) {
  const data = new DataView(bytes);
  const split = data.getUint32(0) === IPR_BORDER_MAGIC;
  const south = tx === -1 && split && data.byteLength >= 12 && data.getUint16(10, true) === 2;
  const { size, count, first, local, parts } = tx === 0
    ? { size: 27890, count: 125, first: 512, local: 28292, parts: [{ slot: 639, x: 0, z: -2, extra: 411 }] }
    : { size: 22376, count: 67, first: 128, local: south ? 23016 : 22538,
        parts: [{ slot: 197, x: 0, z: -1, extra: 297 }] };
  if (south) parts.push({ slot: 198, x: -1, z: 0, extra: 95 });
  if (!split && bytes.byteLength !== size) throw new Error('Neplatná délka základu IPRC.');
  const base = split ? decodeBaseTile(bytes, tx, tz, { local, parts }) : decodeCompactTile(data, tx, tz);
  if (base.size !== count + (split ? parts.length : 0) ||
      [...base.keys()].some((slot, i) => slot !== (i < count ? first + i : parts[i - count].slot))) {
    throw new Error('Neúplné sloty základu IPRC.');
  }
  return base;
}

// Pouze Klárov D28. Původní IPRB v2 má jediný roh a jako místní
// blok tři přesahy v1. Čteme přímo tyto dvě vrstvy bez rekurze.
function decodeKlarovBase(bytes, tx, tz) {
  const data = new DataView(bytes);
  const check = ok => { if (!ok) throw new Error('Změněný základ IPRB Klárova.'); };
  check(bytes.byteLength === 10149 && data.getUint32(0) === IPR_BORDER_MAGIC &&
    data.getUint16(4, true) === CORNER_VERSION && data.getUint16(10, true) === 1 && data.getUint32(12, true) === 8710);
  let at = 16 + 8710;
  check(data.getUint16(at, true) === 4380 && data.getUint16(at + 2, true) === 3);
  at += 4;
  for (const [x, z, nv, nt] of [[-2, -1, 48, 57], [-2, 0, 23, 21], [-1, -1, 9, 7]]) {
    check(data.getInt16(at, true) === x && data.getInt16(at + 2, true) === z &&
      data.getUint16(at + 4, true) === nv && data.getUint16(at + 6, true) === nt);
    at += 8 + 10 * nv + 7 * nt;
  }
  const readLocal = block => {
    check(new DataView(block).getUint32(0) === IPR_BORDER_MAGIC);
    const local = decodeBaseTile(block, tx, tz, { plain: true, local: 8347, parts: [
      { slot: 4376, x: -2, z: -2, extra: 218 },
      { slot: 4377, x: -2, z: 0, extra: 56 },
      { slot: 4378, x: -2, z: 0, extra: 43 },
    ] });
    check(local.size === 30 && [...local.keys()].every((s, i) => s === (i < 2 ? 23 : 4350) + i));
    return local;
  };
  return decodeCornerTile(data, tx, tz, readLocal, IPR3_MAX_OBJECTS, IPR_MAX_FRAGMENTS);
}

// Ostatní základy smějí obsahovat jen původní IPR3 nebo IPRB v1.
function decodeBaseTile(bytes, tx, tz, border) {
  const data = new DataView(bytes);
  if (data.byteLength < 4 || data.getUint32(0) !== IPR_BORDER_MAGIC) return decodeV1(data, tx, tz);
  if (data.byteLength < 16 || data.getUint16(4, true) !== 1 ||
      data.getInt16(6, true) !== tx || data.getInt16(8, true) !== tz) throw new Error('Neplatná hlavička IPRB.');
  const count = data.getUint16(10, true);
  if (!count || count > IPR_MAX_FRAGMENTS || (border && count !== border.parts.length)) throw new Error('Neplatný počet fragmentů IPRB.');

  const centre = tx === 0 && tz === 0 && count === 3 && data.byteLength >= 20 && data.getUint32(16) === IPRC_MAGIC;
  let offset = 12;
  function read(x, z, localBlock = false, extraLength) {
    if (offset + 4 > data.byteLength) throw new Error('Chybí délka části IPRB.');
    const length = data.getUint32(offset, true);
    offset += 4;
    if (offset + length > data.byteLength) throw new Error('Neúplná část IPRB.');
    const block = new DataView(bytes, offset, length);
    if (border && length !== (localBlock ? border.local : extraLength)) throw new Error('Neplatná délka části IPRB.');
    const compact = localBlock && (border || centre || (tx === -1 && tz === 0)) && length >= 4 && block.getUint32(0) === IPRC_MAGIC;
    if (border && localBlock && Boolean(border.plain) === compact) throw new Error('Neplatný typ místního bloku IPRB.');
    const part = decodeV1(compact ? expandIprBlock(block) : block, x, z);
    offset += length;
    return part;
  }
  const local = read(tx, tz, true);
  if (centre && (local.size !== 82 || [...local.keys()].some((slot, i) => slot !== 2432 + i))) {
    throw new Error('Neúplný místní blok Havelské.');
  }
  for (const faces of local.values()) {
    if (faces.some(f => f.kind === 3) || !faces.some(f => f.kind === 1)) throw new Error('IPRB očekává střechu.');
  }
  let previous = 0;
  for (let i = 0; i < count; i++) {
    if (offset + 6 > data.byteLength) throw new Error('Chybí fragment IPRB.');
    const slot = data.getUint16(offset, true), x = data.getInt16(offset + 2, true), z = data.getInt16(offset + 4, true);
    offset += 6;
    const expected = border?.parts[i];
    if ((expected && (slot !== expected.slot || x !== expected.x || z !== expected.z)) ||
        (centre && (slot !== 2511 + i || x !== -1 || z !== 0)) ||
        !local.has(slot) || slot <= previous || Math.abs(tx - x) + Math.abs(tz - z) !== 1) {
      throw new Error('Cizí nebo duplicitní fragment IPRB.');
    }
    previous = slot;
    const part = read(x, z, false, expected?.extra), extra = part.get(slot);
    if (part.size !== 1 || !extra || extra.some(f => f.kind === 3)) throw new Error('Jiný zdroj fragmentu IPRB.');
    const axis = x === tx ? 2 : 0;
    const edge = (axis === 2 ? Math.max(tz, z) : Math.max(tx, x)) * TILE_SIZE;
    const home = local.get(slot);
    if (cutEdges(home, axis, edge) !== cutEdges(extra, axis, edge)) throw new Error('Odlišný řez IPRB.');
    local.set(slot, home.concat(extra));
  }
  if (offset !== data.byteLength) throw new Error('Nadbytečná data IPRB.');
  return local;
}

// Porovnat celé úseky řezu včetně výšek. Samotná shoda slotu nestačí.
function cutEdges(faces, axis, edge) {
  const segments = new Set();
  for (const { kind, points } of faces) {
    if (kind !== 1) continue;
    const onEdge = points.filter(p => p[axis] === edge);
    if (onEdge.length < 2) continue;
    const key = onEdge.map(p => p.join()).sort().join(';');
    if (onEdge.length !== 2 || segments.has(key)) throw new Error('Nejednoznačný řez IPRB.');
    segments.add(key);
  }
  if (!segments.size) throw new Error('Bez společné hrany IPRB.');
  return [...segments].sort().join('|');
}

/** IPR3, verze 1. Souřadnice x/z po decimetrech od rohu dlaždice, y od data terénu. */
function decodeV1(data, tx, tz) {
  if (data.byteLength < 12 || data.getUint32(0) !== IPR3_MAGIC || data.getUint16(4, true) !== IPR3_VERSION ||
    data.getInt16(6, true) !== tx || data.getInt16(8, true) !== tz) throw new Error('Neplatná hlavička IPR3.');
  const result = new Map();
  const n = data.getUint16(10, true);
  if (!n || n > IPR3_MAX_OBJECTS) throw new Error('Neplatný počet objektů IPR3.');
  let o = 12;
  for (let i = 0; i < n; i++) {
    if (o + 6 > data.byteLength) throw new Error('Neúplný objekt IPR3.');
    const slot = data.getUint16(o, true), nv = data.getUint16(o + 2, true), nt = data.getUint16(o + 4, true);
    o += 6;
    if (!slot || result.has(slot) || nv < 3 || !nt || o + nv * 6 + nt * 7 > data.byteLength) throw new Error('Neplatný objekt IPR3.');
    const vertices = [];
    for (let j = 0; j < nv; j++, o += 6) {
      const x = data.getInt16(o, true), y = data.getInt16(o + 2, true), z = data.getInt16(o + 4, true);
      if (x < 0 || x > IPR3_TILE_UNITS || z < 0 || z > IPR3_TILE_UNITS) throw new Error('Vrchol mimo dlaždici IPR3.');
      vertices.push([tx * TILE_SIZE + x / IPR3_QUANTIZATION, y / IPR3_QUANTIZATION, tz * TILE_SIZE + z / IPR3_QUANTIZATION]);
    }
    const faces = [];
    for (let j = 0; j < nt; j++, o += 7) {
      const a = data.getUint16(o, true), b = data.getUint16(o + 2, true), c = data.getUint16(o + 4, true), kind = data.getUint8(o + 6);
      if (a >= nv || b >= nv || c >= nv || a === b || b === c || a === c || (kind !== 1 && kind !== 2 && kind !== 3)) {
        throw new Error('Neplatný trojúhelník IPR3.');
      }
      faces.push({ kind, points: [vertices[a], vertices[b], vertices[c]] });
    }
    result.set(slot, faces);
  }
  if (o !== data.byteLength) throw new Error('Nadbytečná data IPR3.');
  return result;
}

// Jedna naměřená střecha na každý schválený obrys OSM. Ostatní dlaždice mají vlastní vazby.
export function bindIprBuildingTile(faces, approved, links) {
  if (!Array.isArray(links) || faces.size !== approved.size) return null;
  const pairs = links.filter(pair => approved.has(pair?.slot));
  if (pairs.length !== approved.size) return null;
  const byOsm = new Map();
  for (const { id, slot } of pairs) {
    const roof = faces.get(slot);
    if (approved.get(slot) !== id || byOsm.has(id) ||
      !roof?.some(f => f.kind === 1) || roof.some(f => f.kind === 3)) return null;
    byOsm.set(id, roof);
  }
  return byOsm;
}
