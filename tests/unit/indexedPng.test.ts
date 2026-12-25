import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeIndexedPng, indexedToRgba, unfilterRows } from '../../src/world/indexedPng';
// @ts-expect-error JS modul pipeline bez typů
import { encodeIndexedPng } from '../../tools/lib/png.mjs';

const ab = (b: Uint8Array): ArrayBuffer => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;

describe('indexovaný PNG ve workeru', () => {
  it('dekóduje výstup kodéru pipeline (filtr Sub) bajtově shodně', async () => {
    const w = 37, h = 23, palette = [[0, 0, 0], [200, 10, 20], [30, 140, 60], [250, 250, 250]];
    const px = new Uint8Array(w * h).map((_, i) => (i * 7 + (i >> 5)) % palette.length);
    const img = await decodeIndexedPng(ab(encodeIndexedPng(w, h, px, palette)));
    expect([img.width, img.height]).toEqual([w, h]);
    expect(Array.from(img.pixels)).toEqual(Array.from(px));
    const rgba = indexedToRgba(img);
    expect(Array.from(rgba.subarray(4, 8))).toEqual([...palette[px[1]], 255]);
  });
  it('zpětné filtry Up, Average a Paeth', () => {
    // 2 × 2: řádek 0 filtr None, řádek 1 postupně Up / Average / Paeth
    const row0 = [0, 10, 20];
    expect(Array.from(unfilterRows(new Uint8Array([...row0, 2, 5, 5]), 2, 2))).toEqual([10, 20, 15, 25]);
    expect(Array.from(unfilterRows(new Uint8Array([...row0, 3, 5, 5]), 2, 2))).toEqual([10, 20, 10, 20]);
    expect(Array.from(unfilterRows(new Uint8Array([...row0, 4, 5, 5]), 2, 2))).toEqual([10, 20, 15, 25]);
  });
  it('textura krajinného pokryvu okolí (4096², 12 barev)', async () => {
    const img = await decodeIndexedPng(ab(readFileSync('public/data/region/landcover.png')));
    expect([img.width, img.height, img.palette.length]).toEqual([4096, 4096, 36]);
    let max = 0;
    for (const v of img.pixels) if (v > max) max = v;
    expect(max).toBeLessThan(12);
  });
});
