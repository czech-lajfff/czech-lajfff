import type { Rect } from './groundPaint';

const LIN = Float64Array.from({ length: 256 }, (_, i) => Math.pow(i / 255, 2.2));

const isGreenRgb = (r: number, g: number, b: number): boolean => {
  const rl = LIN[r], gl = LIN[g], bl = LIN[b];
  return Math.min((gl - rl) * 20 - 0.2, (gl - bl) * 20 - 0.4) > 0;
};

/** podíl zelené v obrázku po buňkách n × n; pravidlo zeleně je stejné jako `seasonGreen` v Terrain.ts */
export function greenCells(rgba: ArrayLike<number>): Uint8Array {
  const out = new Uint8Array(rgba.length / 4);
  for (let i = 0; i < out.length; i++) {
    out[i] = isGreenRgb(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]) ? 1 : 0;
  }
  return out;
}

/** 1-bitová maska zeleně s rozlišením `px × px` (např. plných 2048² = 0,5 m/px zabere 512 KiB). */
export interface GreenGrid { bits: Uint8Array; px: number }

/**
 * Spočítá 1-bitovou masku zeleně přímo z RGBA bajtů bez `getImageData` za jízdy.
 * Při `dstPx < srcPx` (dělitelné beze zbytku) zprůměruje čtvercový blok jako zmenšení do bitmapy detailu.
 */
export function packGreenCells(rgba: ArrayLike<number>, srcPx: number, dstPx = srcPx): GreenGrid {
  if (dstPx <= 0 || srcPx <= 0 || srcPx % dstPx !== 0) throw new Error(`packGreenCells: neplatné rozměry ${srcPx} -> ${dstPx}`);
  const step = srcPx / dstPx, area = step * step, bits = new Uint8Array(Math.ceil((dstPx * dstPx) / 8));
  for (let y = 0; y < dstPx; y++) {
    const sy0 = y * step;
    for (let x = 0; x < dstPx; x++) {
      let r: number, g: number, b: number;
      if (step === 1) {
        const o = (sy0 * srcPx + x) * 4;
        r = rgba[o]; g = rgba[o + 1]; b = rgba[o + 2];
      } else {
        const sx0 = x * step;
        let rs = 0, gs = 0, bs = 0;
        for (let dy = 0; dy < step; dy++) {
          let o = ((sy0 + dy) * srcPx + sx0) * 4;
          for (let dx = 0; dx < step; dx++, o += 4) {
            rs += rgba[o]; gs += rgba[o + 1]; bs += rgba[o + 2];
          }
        }
        r = Math.round(rs / area); g = Math.round(gs / area); b = Math.round(bs / area);
      }
      if (isGreenRgb(r, g, b)) {
        const idx = y * dstPx + x;
        bits[idx >> 3] |= 1 << (idx & 7);
      }
    }
  }
  return { bits, px: dstPx };
}

/** Zda je v bodě `(x, z)` zeleň podle předpočítané masky; mimo `rect` vrací `null`. */
export function sampleGreenGrid(grid: GreenGrid, rect: Rect, x: number, z: number): boolean | null {
  const i = Math.floor((x - rect.minX) * grid.px / (rect.maxX - rect.minX));
  const j = Math.floor((z - rect.minZ) * grid.px / (rect.maxZ - rect.minZ));
  if (i < 0 || j < 0 || i >= grid.px || j >= grid.px) return null;
  const idx = j * grid.px + i;
  return ((grid.bits[idx >> 3] >> (idx & 7)) & 1) === 1;
}

/** Zda je v okolí `radius` m kolem `(x, z)` aspoň jedna zelená buňka předpočítané masky. */
export function anyGreenNear(grid: GreenGrid, rect: Rect, x: number, z: number, radius: number): boolean {
  const k = grid.px / (rect.maxX - rect.minX);
  const at = (v: number, o: number) => Math.max(0, Math.min(grid.px - 1, Math.floor((v - o) * k)));
  const i0 = at(x - radius, rect.minX), i1 = at(x + radius, rect.minX);
  const j0 = at(z - radius, rect.minZ), j1 = at(z + radius, rect.minZ);
  for (let j = j0; j <= j1; j++) {
    const row = j * grid.px;
    for (let i = i0; i <= i1; i++) {
      const idx = row + i;
      if (((grid.bits[idx >> 3] >> (idx & 7)) & 1) === 1) return true;
    }
  }
  return false;
}
