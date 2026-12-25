import { TILE_SIZE } from './worldCodec.mjs';

// IPRB v2: za hlavičkou je délka a nezměněný soubor v1 (nebo délka 0),
// potom skupiny slotů. První díl skupiny je místní, zbytek v pořadí tx, tz.
// Milimetry v XZ: v Klimentské by se na decimetrech obrátily dva klíny.
// Výšky zůstávají v decimetrech od data terénu jako ve v1.
export const CORNER_VERSION = 2;
export const CORNER_XZ = 1000;

function need(ok) {
  if (!ok) throw new Error('Neplatný nebo neúplný rohový přesah IPRB.');
}

// Srovnat všechny úseky včetně obou kót. Odmítnout i násobné pokrytí
// stejného intervalu různými výškami. Na konci intervalu smí být schod.
function profile(faces, axis, edge, layer) {
  const along = 2 - axis, segments = [];
  for (const { points, kind } of faces) {
    if (kind !== layer) continue;
    const ends = points.filter(p => p[axis] === edge);
    if (ends.length < 2) continue;
    const [a, b] = ends.sort((a, b) => a[along] - b[along]);
    need(ends.length === 2 && a[along] < b[along]);
    segments.push([a[along], b[along], a[1], b[1]]);
  }
  segments.sort((a, b) => a[0] - b[0]);
  need(segments.every((s, i) => !i || segments[i - 1][1] <= s[0]));
  return segments.map(s => s.join()).join(';');
}

function checkCorner(parts) {
  const xs = parts.map(p => p.x), zs = parts.map(p => p.z);
  need(Math.max(...xs) - Math.min(...xs) === 1 && Math.max(...zs) - Math.min(...zs) === 1);
  // Dva řezy na každém dílu. Ani zkrácení 4 → 3 nesmí nechat volný řez.
  for (const p of parts) {
    for (const axis of [0, 2]) {
      const q = parts.find(q => axis === 0 ? q.x !== p.x && q.z === p.z : q.z !== p.z && q.x === p.x);
      const edge = Math.max(...(axis === 0 ? xs : zs)) * TILE_SIZE;
      for (const kind of [1, 2]) {
        const cut = profile(p.faces, axis, edge, kind);
        if (!q) need(!cut);
        else need((kind === 2 || cut) && cut === profile(q.faces, axis, edge, kind));
      }
    }
  }
}

export function decodeCornerTile(data, tx, tz, decodeLegacy, maxObjects, maxFragments) {
  need(data.getInt16(6, true) === tx && data.getInt16(8, true) === tz);
  const groups = data.getUint16(10, true), size = data.getUint32(12, true);
  let offset = 16 + size, fragments = 0;
  need(groups > 0 && groups * 2 <= maxFragments && offset < data.byteLength);
  let result = new Map();
  if (size) {
    need(size >= 12 && data.getUint16(20, true) === 1);
    result = decodeLegacy(data.buffer.slice(data.byteOffset + 16, data.byteOffset + offset), tx, tz);
    if (data.getUint32(16) === data.getUint32(0)) fragments = data.getUint16(26, true);
    for (const faces of result.values()) need(faces.some(f => f.kind === 1) && !faces.some(f => f.kind === 3));
  }
  need(result.size + groups <= maxObjects);
  function take(length) {
    const start = offset;
    offset += length;
    need(offset <= data.byteLength);
    return start;
  }
  const u16 = () => data.getUint16(take(2), true);
  const i16 = () => data.getInt16(take(2), true);
  const i32 = () => data.getInt32(take(4), true);
  let previous = 0;
  for (let i = 0; i < groups; i++) {
    const slot = u16(), count = u16();
    fragments += count - 1;
    need(slot > previous && !result.has(slot) && (count === 3 || count === 4) && fragments <= maxFragments);
    previous = slot;
    const parts = [];
    for (let j = 0; j < count; j++) {
      const x = i16(), z = i16(), last = parts.at(-1);
      need((x === tx && z === tz) === (j === 0));
      if (j > 1) need(x > last.x || (x === last.x && z > last.z));
      const nv = u16(), nt = u16();
      need(nv >= 3 && nt && offset + 10 * nv + 7 * nt <= data.byteLength);
      const vertices = [], unique = new Set();
      for (let k = 0; k < nv; k++) {
        const a = i32() / CORNER_XZ, h = i16() / 10, b = i32() / CORNER_XZ;
        need(a >= x * TILE_SIZE && a <= (x + 1) * TILE_SIZE && b >= z * TILE_SIZE && b <= (z + 1) * TILE_SIZE);
        const point = [a, h, b];
        unique.add(point.join());
        need(unique.size === k + 1);
        vertices.push(point);
      }
      const faces = [], seen = new Set();
      for (let k = 0; k < nt; k++) {
        const a = u16(), b = u16(), c = u16(), kind = data.getUint8(offset++);
        need(a < nv && b < nv && c < nv && a !== b && b !== c && a !== c && (kind === 1 || kind === 2));
        const key = [a, b, c].sort().join();
        need(!seen.has(key));
        seen.add(key);
        faces.push({ kind, points: [vertices[a], vertices[b], vertices[c]] });
      }
      need(faces.some(f => f.kind === 1));
      parts.push({ x, z, faces });
    }
    checkCorner(parts);
    result.set(slot, parts.flatMap(p => p.faces));
  }
  need(offset === data.byteLength);
  return new Map([...result].sort(([a], [b]) => a - b));
}
