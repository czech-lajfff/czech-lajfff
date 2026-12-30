// Kde na zemi stojí voda a kde je zeleň, spočítané na procesoru pro cákance a rozvířené listí (#1408). Čistá logika bez three.js.
import { greenCells, sampleGreenGrid, type GreenGrid } from './greenCells';

const fract = (v: number): number => v - Math.floor(v);
const smooth = (a: number, b: number, v: number): number => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const f = Math.fround;
/** po každém kroku zaokrouhlené na float32 jako na kartě: dál od počátku by se jinak kaluže rozešly s obrazem */
function hash(x: number, y: number): number {
  const a = f(fract(f(x * f(0.1031)))), b = f(fract(f(y * f(0.11369)))), d = f(f(a * f(a + f(34.56))) + f(b * f(b + f(34.56))));
  return f(fract(f(f(a + d) * f(b + d))));
}
function basin(x: number, y: number): number {
  const i = Math.floor(x), j = Math.floor(y), u = (x - i) * (x - i) * (3 - 2 * (x - i)), v = (y - j) * (y - j) * (3 - 2 * (y - j));
  return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v;
}
/** podíl kaluže v bodě 0–1; stejný vzorec jako `wetPuddleCoverage` v shaderu země (`city/Weather.ts`), musí s ním zůstat shodný */
export const puddleAt = (x: number, z: number): number => smooth(0.59, 0.63, 0.82 * basin(x * 0.36, z * 0.36) + 0.18 * basin(x * 1.45 + 17, z * 1.45 + 31));
/** hloubka vody v kaluži 0–1 podle mokra (`standingWater` tamtéž) */
export const puddleDepth = (wet: number): number => smooth(0.04, 0.34, wet);

interface Painted { bitmap: CanvasImageSource; rect: { minX: number; minZ: number; maxX: number; maxZ: number }; green?: GreenGrid }
const CELLS = 192, SPAN = 96;

/** zeleň z malované země v okolí kamery; z workeru bere předpočítanou 1-bitovou masku bez `getImageData` za jízdy */
export class GreenMap {
  private green: Uint8Array | null = null;
  private grid: GreenGrid | null = null;
  private from: Painted | null = null;
  private x = 0; private z = 0;
  private canvas: OffscreenCanvasRenderingContext2D | null = null;

  update(painted: Painted | null, x: number, z: number): void {
    if (!painted) {
      this.from = null; this.grid = null; this.green = null;
      return;
    }
    if (painted.green) {
      // Masku spočítal worker z RGBA bez čtení zpět z karty.
      this.from = painted; this.grid = painted.green; this.green = null;
      return;
    }
    this.grid = null;
    if (painted === this.from && Math.max(Math.abs(x - this.x), Math.abs(z - this.z)) < SPAN / 4) return;
    this.from = painted; this.x = x; this.z = z; this.green = null;
    this.canvas ??= typeof OffscreenCanvas === 'undefined' ? null : new OffscreenCanvas(CELLS, CELLS).getContext('2d', { willReadFrequently: true });
    const c = this.canvas;
    if (!c) return;
    const { rect, bitmap } = painted, kx = (bitmap as ImageBitmap).width / (rect.maxX - rect.minX), kz = (bitmap as ImageBitmap).height / (rect.maxZ - rect.minZ);
    c.clearRect(0, 0, CELLS, CELLS);
    c.drawImage(bitmap, (x - SPAN / 2 - rect.minX) * kx, (z - SPAN / 2 - rect.minZ) * kz, SPAN * kx, SPAN * kz, 0, 0, CELLS, CELLS);
    this.green = greenCells(c.getImageData(0, 0, CELLS, CELLS).data);
  }

  at(x: number, z: number): boolean | null {
    if (this.grid && this.from) return sampleGreenGrid(this.grid, this.from.rect, x, z);
    const i = Math.floor((x - this.x + SPAN / 2) * CELLS / SPAN), j = Math.floor((z - this.z + SPAN / 2) * CELLS / SPAN);
    return this.green && i >= 0 && j >= 0 && i < CELLS && j < CELLS ? this.green[j * CELLS + i] === 1 : null;
  }
}
