import { readPublishedIpr } from '../lib/ipr-published.mjs';
import { expect, it } from 'vitest';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { APPEND_MAGIC, appendedLayers } from '../../src/data/iprAppend.mjs';

const file = (tx, tz) => Uint8Array.from(readPublishedIpr(`public/data/ipr-3d/t_${tx}_${tz}.bin`));
const prior = bytes => bytes.slice(16, 16 + new DataView(bytes.buffer).getUint32(12, true));

it('vrstva IPRA ponechá dosavadní sloty a přidá jen své', () => {
  for (const { tx, tz, slots } of appendedLayers) {
    const bytes = file(tx, tz), view = new DataView(bytes.buffer);
    expect(view.getUint32(0)).toBe(APPEND_MAGIC);
    const tile = decodeIprTile(bytes.buffer, tx, tz), base = decodeIprTile(prior(bytes).buffer, tx, tz);
    expect([...tile.keys()]).toEqual([...base.keys(), ...slots]);
    for (const [slot, faces] of base) expect(tile.get(slot)).toEqual(faces);
    for (const slot of slots) expect(tile.get(slot).some(f => f.kind === 1)).toBe(true);
  }
});

it('vrstva IPRA odmítne cizí dlaždici, zkrácení a vnoření', () => {
  const { tx, tz } = appendedLayers[0], bytes = file(tx, tz);
  expect(() => decodeIprTile(bytes.buffer, tx + 1, tz)).toThrow('Neplatná hlavička IPRA.');
  expect(() => decodeIprTile(bytes.slice(0, 16 + new DataView(bytes.buffer).getUint32(12, true) + 4).buffer, tx, tz))
    .toThrow('Neúplná vrstva IPRA.');
  const added = bytes.subarray(16 + prior(bytes).length), nested = new Uint8Array(16 + bytes.length + added.length);
  nested.set(bytes.subarray(0, 16));
  new DataView(nested.buffer).setUint32(12, bytes.length, true);
  nested.set(bytes, 16);
  nested.set(added, 16 + bytes.length);
  expect(() => decodeIprTile(nested.buffer, tx, tz)).toThrow('Vnořená vrstva IPRA.');
  const count = bytes.slice();
  new DataView(count.buffer).setUint16(10, 0, true);
  expect(() => decodeIprTile(count.buffer, tx, tz)).toThrow('Neplatná hlavička IPRA.');
});
