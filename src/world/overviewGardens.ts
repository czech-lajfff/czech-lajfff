// Zahrady v přehledové textuře města (#1404, docs/ZAHRADY.md). Přehled zahrad má půl megabajtu a při startu by zdržel hru,
// proto se stahuje až po něm a zem se domaluje po dílcích. Dlaždice kolem hráče mají přednost.
import type { GardenShape } from '../data/gardenCodec.mjs';
import { paintGround, type PaintLayers, type Rect } from './groundPaint';
import { writeAlpha } from './groundShade';
import { retryDelay } from './tileRetry';

/** strana dílku přehledové textury (px); jeden se maluje asi 15 ms a na GPU jde celý v jednom snímku */
export const PATCH_PX = 512;

/** Podklady, ze kterých vznikl přehled města. Worker je drží jen do domalování zahrad. */
export interface FarGround { layers: PaintLayers; rect: Rect; px: number; /** podíl volné oblohy n × n (groundShade.ts) */ sky?: { open: Float32Array; n: number } }

const PAD = 60; // okraj pro tahy silnic, stejný jako v paintGround
type Box = [minX: number, minZ: number, maxX: number, maxZ: number];
function boxOf(p: ArrayLike<number>): Box {
  const b: Box = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 2) { b[0] = Math.min(b[0], p[i]); b[1] = Math.min(b[1], p[i + 1]); b[2] = Math.max(b[2], p[i]); b[3] = Math.max(b[3], p[i + 1]); }
  return b;
}
const touches = (b: Box, r: Rect, pad: number) => b[2] >= r.minX - pad && b[0] <= r.maxX + pad && b[3] >= r.minZ - pad && b[1] <= r.maxZ + pad;
/** výběr prvků podle obdélníku; obálky se spočítají jednou pro všechny dílky */
function picker<T>(list: T[], ring: (item: T) => ArrayLike<number>, pad: number): (r: Rect) => T[] {
  const boxes = list.map((item) => boxOf(ring(item)));
  return (r) => list.filter((_, i) => touches(boxes[i], r, pad));
}

export interface GardenPatch { x: number; y: number; paint: (g: OffscreenCanvasRenderingContext2D) => Uint8ClampedArray<ArrayBuffer> }

/** Dílky přehledu, do kterých zasahuje nějaká zahrada. Vyjdou stejně jako výřez z přehledu malovaného najednou. */
export function gardenPatches({ layers, rect, px, sky }: FarGround, shapes: GardenShape[]): GardenPatch[] {
  const mx = (rect.maxX - rect.minX) / px, mz = (rect.maxZ - rect.minZ) / px, out: GardenPatch[] = [];
  const areas = picker(layers.areas, (a) => a.p, PAD), roads = picker(layers.roads, (r) => r.p, PAD), rails = picker(layers.rails, (r) => r.p, PAD);
  const buildings = picker(layers.buildings, (p) => p, PAD), gardens = picker(shapes, (s) => s.p, 0);
  for (let y = 0; y < px; y += PATCH_PX) for (let x = 0; x < px; x += PATCH_PX) {
    const r = { minX: rect.minX + x * mx, minZ: rect.minZ + y * mz, maxX: rect.minX + (x + PATCH_PX) * mx, maxZ: rect.minZ + (y + PATCH_PX) * mz };
    const gardenShapes = gardens(r);
    if (!gardenShapes.length) continue;
    out.push({ x, y, paint: (g) => {
      paintGround(g, r, PATCH_PX, { ...layers, gardenShapes, areas: areas(r), roads: roads(r), rails: rails(r), buildings: buildings(r) });
      const { data } = g.getImageData(0, 0, PATCH_PX, PATCH_PX);
      if (sky) writeAlpha(data, PATCH_PX, sky.open, sky.n, px, x, y);
      return data;
    } });
  }
  return out;
}

const pause = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

/** Stažení s opakováním po výpadku a malování po krocích, mezi kterými worker vyřizuje dlaždice. */
export class GardenRepaint {
  private wake?: () => void;

  /** @param busy worker právě načítá dlaždice nebo maluje okolí hráče */
  constructor(private readonly load: () => Promise<GardenShape[]>, private readonly steps: (shapes: GardenShape[]) => Promise<(() => void)[]>, private readonly busy: () => boolean) {}

  /** síť je zpět */
  retryNow(): void { this.wake?.(); }

  async run(): Promise<void> {
    const shapes = await this.retry(this.load);
    await this.idle();
    // Také podklady města se po obnově workeru stahují znovu.
    for (const step of await this.retry(() => this.steps(shapes))) {
      await this.idle();
      step();
    }
  }

  /** pustí ke slovu zprávy workeru a počká, až nenačítá dlaždice */
  async idle(): Promise<void> { do await pause(this.busy() ? 50 : 0); while (this.busy()); }

  private async retry<T>(what: () => Promise<T>): Promise<T> {
    for (let fails = 1; ; fails++) {
      try { return await what(); } catch (e) {
        console.warn('Přehled zahrad se nenačetl, zkusím to znovu:', (e as Error).message);
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, retryDelay(fails));
          this.wake = () => { clearTimeout(timer); resolve(); };
        });
        this.wake = undefined;
      }
    }
  }
}
