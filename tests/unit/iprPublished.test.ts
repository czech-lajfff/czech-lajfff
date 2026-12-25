import { describe, expect, it } from 'vitest';
// @ts-expect-error testovací pomůcka bez deklarací
import { publishedIpr } from '../lib/ipr-published.mjs';

const packedLiteral = (payload: readonly number[]): Buffer => {
  const header = Buffer.alloc(12);
  header.write('IPRZ', 0, 'ascii');
  header.writeUInt16LE(1, 4);
  header.writeUInt16LE(1, 6);
  header.writeUInt32LE(payload.length, 8);
  return Buffer.concat([header, Buffer.from([0, payload.length, ...payload])]);
};

describe('ipr-published: publishedIpr', () => {
  it('soubor bez obalu vrací se stejnými bajty', () => {
    const input = Buffer.from([1, 2, 3, 250]);
    const out = publishedIpr(input);
    expect(Buffer.isBuffer(out)).toBe(true);
    expect([...out]).toEqual([1, 2, 3, 250]);
  });

  it('přijímá Uint8Array pohled s nenulovým byteOffset', () => {
    const backing = new Uint8Array([9, 9, 1, 2, 3, 9]);
    const view = backing.subarray(2, 5);
    expect([...publishedIpr(view)]).toEqual([1, 2, 3]);
  });

  it('přijímá ArrayBuffer', () => {
    const buffer = new Uint8Array([4, 5, 6]).buffer;
    expect([...publishedIpr(buffer)]).toEqual([4, 5, 6]);
  });

  it('rozbalí literal úsek obalu IPRZ', () => {
    expect([...publishedIpr(packedLiteral([7, 8, 9]))]).toEqual([7, 8, 9]);
  });

  it('poškozená hlavička obalu vyhazuje chybu', () => {
    const bad = packedLiteral([7, 8, 9]);
    bad.writeUInt16LE(99, 4);
    expect(() => publishedIpr(bad)).toThrow(/Neplatný obal IPRZ/);
  });
});
