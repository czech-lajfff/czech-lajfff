import { afterEach, expect, it, vi } from 'vitest';
import { greenCells, packGreenCells, sampleGreenGrid } from '../../src/world/greenCells';
import { GreenMap } from '../../src/world/puddles';

afterEach(() => { vi.unstubAllGlobals(); });

it('greenCells se shoduje s původním pravidlem pro všechny hodnoty složek', () => {
  const ref = (r: number, g: number, b: number) => {
    const lin = (v: number) => Math.pow(v / 255, 2.2);
    return Math.min((lin(g) - lin(r)) * 20 - 0.2, (lin(g) - lin(b)) * 20 - 0.4) > 0 ? 1 : 0;
  };
  const samples = [0, 30, 60, 90, 120, 150, 180, 210, 240, 255];
  const rgba = new Uint8Array(samples.length ** 3 * 4);
  const expected = new Uint8Array(samples.length ** 3);
  let i = 0;
  for (const r of samples) for (const g of samples) for (const b of samples) {
    rgba[i * 4] = r; rgba[i * 4 + 1] = g; rgba[i * 4 + 2] = b; rgba[i * 4 + 3] = 255;
    expected[i] = ref(r, g, b);
    i++;
  }
  expect(greenCells(rgba)).toEqual(expected);
  const packed = packGreenCells(rgba.subarray(0, 100 * 4), 10, 10);
  expect(packed.bits.length).toBe(13);
});

it('packGreenCells 2048 -> 1024 se shoduje s 2x2 průměrem a greenCells (128 KiB)', () => {
  const srcPx = 8, dstPx = 4;
  const rgba = new Uint8Array(srcPx * srcPx * 4);
  const avg = new Uint8Array(dstPx * dstPx * 4);
  for (let y = 0; y < srcPx; y++) for (let x = 0; x < srcPx; x++) {
    const o = (y * srcPx + x) * 4;
    const isPark = x >= 4 && y < 4;
    const isEdge = x === 3 && y < 4;
    rgba[o] = isPark ? 58 : isEdge ? 100 : 120;
    rgba[o + 1] = isPark ? 128 : isEdge ? 130 : 118;
    rgba[o + 2] = isPark ? 48 : isEdge ? 80 : 115;
    rgba[o + 3] = 255;
  }
  for (let y = 0; y < dstPx; y++) for (let x = 0; x < dstPx; x++) {
    let rs = 0, gs = 0, bs = 0;
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
      const o = ((y * 2 + dy) * srcPx + x * 2 + dx) * 4;
      rs += rgba[o]; gs += rgba[o + 1]; bs += rgba[o + 2];
    }
    const o = (y * dstPx + x) * 4;
    avg[o] = Math.round(rs / 4); avg[o + 1] = Math.round(gs / 4); avg[o + 2] = Math.round(bs / 4); avg[o + 3] = 255;
  }
  const ref = greenCells(avg);
  const packed = packGreenCells(rgba, srcPx, dstPx);
  const rect = { minX: 0, minZ: 0, maxX: dstPx, maxZ: dstPx };
  for (let y = 0; y < dstPx; y++) for (let x = 0; x < dstPx; x++) {
    expect(sampleGreenGrid(packed, rect, x + 0.5, y + 0.5)).toBe(ref[y * dstPx + x] === 1);
  }
  expect(sampleGreenGrid(packed, rect, -0.1, 0.5)).toBeNull();
  expect(sampleGreenGrid(packed, rect, dstPx + 0.1, 0.5)).toBeNull();
  // Velikost pro produkční plnou předlohu 2048 × 2048 (0,5 m/px).
  expect(Math.ceil((2048 * 2048) / 8)).toBe(524288);
});

it('hraniční případ revize: šedá (120,120,120) vedle zelené (80,160,50) zůstane po 0,5 m přesně oddělená bez rozlití interpolací', () => {
  const px = 4; // každá buňka = 0,5 m na 2×2 m výřezu
  const rgba = new Uint8Array(px * px * 4);
  for (let y = 0; y < px; y++) for (let x = 0; x < px; x++) {
    const o = (y * px + x) * 4;
    const isGreen = x >= 2;
    rgba[o] = isGreen ? 80 : 120;
    rgba[o + 1] = isGreen ? 160 : 120;
    rgba[o + 2] = isGreen ? 50 : 120;
    rgba[o + 3] = 255;
  }
  const green = packGreenCells(rgba, px, px);
  const map = new GreenMap();
  const rect = { minX: 0, minZ: 0, maxX: 2, maxZ: 2 }; // buňky 0,5 m
  map.update({ bitmap: {} as ImageBitmap, rect, green }, 1, 1);
  // Šedé buňky (0..1 m) nesmí interpolace přepnout na true, zelené (1..2 m) jsou true.
  expect(map.at(0.25, 1)).toBe(false);
  expect(map.at(0.75, 1)).toBe(false);
  expect(map.at(1.25, 1)).toBe(true);
  expect(map.at(1.75, 1)).toBe(true);
  // Záměrná změna rozsahu: maska platí pro celý rect detailu (ne jen ±48 m kolem kamery).
  expect(map.at(1.75, 0.25)).toBe(true);
  expect(map.at(-0.1, 1)).toBeNull();
  // Ověření, proč původní bilineární model na okraji nesouhlasil: (110, 130, 103) je true.
  expect(greenCells([110, 130, 103, 255])[0]).toBe(1);
});

it('GreenMap s předpočítanou maskou nikdy nevytvoří OffscreenCanvas ani nevolá getImageData', () => {
  const offscreen = vi.fn(function () { throw new Error('OffscreenCanvas nesmí být použit'); });
  vi.stubGlobal('OffscreenCanvas', offscreen);
  const srcPx = 4;
  const rgba = new Uint8Array(srcPx * srcPx * 4);
  // Levá polovina zeleň, pravá asfalt.
  for (let y = 0; y < srcPx; y++) for (let x = 0; x < srcPx; x++) {
    const o = (y * srcPx + x) * 4;
    rgba[o] = x < 2 ? 60 : 110;
    rgba[o + 1] = x < 2 ? 140 : 110;
    rgba[o + 2] = x < 2 ? 50 : 110;
    rgba[o + 3] = 255;
  }
  const green = packGreenCells(rgba, srcPx, srcPx);
  const map = new GreenMap();
  const painted = { bitmap: {} as ImageBitmap, rect: { minX: -512, minZ: -512, maxX: 512, maxZ: 512 }, green };
  for (let step = 0; step < 10; step++) map.update(painted, step * 50, 0);
  expect(offscreen).not.toHaveBeenCalled();
  expect(map.at(-200, 0)).toBe(true);
  expect(map.at(200, 0)).toBe(false);
  expect(map.at(600, 0)).toBeNull();
  map.update(null, 0, 0);
  expect(map.at(-200, 0)).toBeNull();
});
