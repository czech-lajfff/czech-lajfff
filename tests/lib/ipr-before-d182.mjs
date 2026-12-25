import { publishedIpr } from './ipr-published.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { APPEND_MAGIC } from '../../src/data/iprAppend.mjs';
import { appendPins } from '../../tools/ipr-3d/append-layer.mjs';

// D182: sejme připojenou vrstvu IPRA a ověří připnutý otisk dosavadního souboru.
// Soubor bez vrstvy vrátí beze změny, takže starší vrstvy se loupou jako dřív.
export function beforeD182(bytes) {
  bytes = publishedIpr(bytes);
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (b.length < 16 || b.readUInt32BE(0) !== APPEND_MAGIC) return b;
  const old = Buffer.from(b.subarray(16, 16 + b.readUInt32LE(12)));
  const file = `t_${b.readInt16LE(6)}_${b.readInt16LE(8)}.bin`;
  assert.equal(createHash('sha256').update(old).digest('hex'), appendPins.get(file), `Pin IPRA ${file}`);
  return old;
}
