import { publishedIpr } from './ipr-published.mjs';
import { LOCAL_VERSION, SHARED_VERSION, DENSE_VERSION, PREDICT_VERSION, CONTEXT_VERSION, TOPOLOGY_VERSION, ORDERED_VERSION, LATTICE_VERSION, FACTOR_VERSION, COLUMN_GRID_VERSION, OPPOSITE_VERSION, localLayer } from '../../src/data/iprLocal.mjs';
import { additions, patches, localRoofs, recodeIndices, surfacePrefix } from '../../src/data/iprPreciseCut.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { borderProofs } from '../../tools/ipr-3d/border-roofs.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { beforeD182 } from './ipr-before-d182.mjs';

const sha = data => createHash('sha256').update(data).digest('hex');

export function beforeD106(bytes) {
  bytes = publishedIpr(bytes);
  bytes = beforeD182(bytes);
  if (![LOCAL_VERSION, SHARED_VERSION, DENSE_VERSION, PREDICT_VERSION, CONTEXT_VERSION, TOPOLOGY_VERSION, ORDERED_VERSION, LATTICE_VERSION, FACTOR_VERSION, COLUMN_GRID_VERSION, OPPOSITE_VERSION].includes(bytes.readUInt16LE(4))) return bytes;
  const specs = localRoofs.filter(s => s.tx === bytes.readInt16LE(6) && s.tz === bytes.readInt16LE(8));
  return Buffer.from(localLayer(new DataView(bytes.buffer, bytes.byteOffset, bytes.length), specs).old.buffer);
}

export function beforeD101(bytes) {
  bytes = publishedIpr(bytes);
  bytes = beforeD106(bytes);
  if (bytes.readUInt16LE(4) !== 11) return bytes;
  const x = bytes.readInt16LE(6), z = bytes.readInt16LE(8);
  const spec = patches.find(s => s.tx === x && s.tz === z);
  const block = surfacePrefix(new DataView(bytes.buffer, bytes.byteOffset, spec.base), x, z);
  const old = Buffer.from(new Uint8Array(block.buffer, block.byteOffset, block.byteLength));
  old.writeUInt16LE(spec.version, 4);
  return old;
}

export function beforeD100(bytes) {
  bytes = publishedIpr(bytes);
  bytes = beforeD101(bytes);
  if (bytes.readUInt16LE(4) !== 10) return bytes;
  const x = bytes.readInt16LE(6), z = bytes.readInt16LE(8);
  const spec = additions.find(s => s.tx === x && s.tz === z);
  const old = Buffer.from(bytes.subarray(0, spec.base));
  recodeIndices(new DataView(old.buffer, old.byteOffset, old.length), x, z, false);
  old.writeUInt16LE(spec.version, 4);
  return old;
}

// Z dekódovaných trojic, bez kopie původního souboru. Obnoví i pořadí
// vrcholů před sloučením stejných XZ a všech pět, resp. dvě přílohy IPRB.
export function beforeD87(bytes) {
  bytes = publishedIpr(bytes);
  bytes = beforeD100(bytes);
  if (bytes.readUInt16LE(4) !== 5) return bytes;
  const z = bytes.readInt16LE(8);
  const tile = decodeIprTile(Uint8Array.from(bytes).buffer, -1, z);
  assert(tile.delete(z === -1 ? 201 : 4344));
  const borders = new Map();
  const objects = Array.from(tile, ([slot, faces]) => {
    const proof = borderProofs.find(p => p.slot === slot);
    if (!proof) return { slot, faces };
    const { owner, neighbour, ipr } = proof;
    borders.set(slot, { owner, neighbour, ipr, input: sha(JSON.stringify(faces)) });
    return { slot, faces, id: ipr };
  });
  const [old] = encodeTiles(objects, { borders, compactAbove: 16384 });
  assert.equal(sha(old.bytes), z === -1 ? 'dc5bb615e2f77fb649c7bcf20025b69eb7cd42027a9bacbada86f56318317e1b'
    : '9e2e84ad8858a60282b3dd691e8a2851b8413e38a982b343d79a28a159d59529');
  return old.bytes;
}
