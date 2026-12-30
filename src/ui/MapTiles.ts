import { retryDelay } from '../world/tileRetry';
import { reportWorkerAssetFailure } from '../core/workerAssetFailure';
import { levelFor, MAX_LEVEL, parentTile, tileKey, tileMetres, tilesIn, TILE_PX, type MapRect, type TileId } from './mapGrid';
import type { MapTheme } from './mapStyle';
import type { MapReply, MapRequest } from './mapWorker';

/** kolik dlaždic zůstane v paměti; velký výřez (4K jich potřebuje přes 120) si mez po dobu otevření mapy zvedne */
export const CACHE = 72;
/** dlaždice navíc kolem velkého výřezu, aby posun tam a zpět nekreslil znovu */
const SPARE = 24;
/** se zavřenou velkou mapou stačí minimapa a pár posledních; dlaždice je 512 × 512, tedy asi 1 MiB */
export const CACHE_CLOSED = 24;
const IN_FLIGHT = 2;
type ToScreen = (x: number, z: number) => [number, number];

/**
 * Kreslená mapa po dlaždicích z workeru. Chybějící dlaždici nahradí výřezem hrubší; dokud není nic, vrátí draw() false
 * a mapa ukáže texturu země. Při výpadku dat nebo bez OffscreenCanvas zůstane u textury.
 */
export class MapTiles {
  private worker: Worker | null = null;
  private ready = false;
  private fails = 0;
  private retryAt = 0;
  private cache = new Map<string, ImageBitmap>();
  private pending = new Set<string>();
  private wanted: { mini: TileId[]; big: TileId[] } = { mini: [], big: [] };
  private theme: MapTheme = 'day';
  /** roste s každou novou dlaždicí; minimapa podle něj pozná, že se má překreslit */
  version = 0;
  onTile: (() => void) | null = null;

  constructor(private world: MapRect, private dataUrl: () => string) {}

  private start(): void {
    if (this.worker || performance.now() < this.retryAt) return;
    try {
      const w = this.worker = new Worker(new URL('./mapWorker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (e: MessageEvent<MapReply>) => this.receive(e.data);
      w.onerror = () => this.fail();
      this.send({ t: 'init', dataUrl: this.dataUrl() });
    } catch { this.fail(); }
  }
  private send(m: MapRequest): void { this.worker?.postMessage(m); }
  private fail(): void {
    reportWorkerAssetFailure('map');
    this.worker?.terminate();
    this.worker = null;
    this.ready = false;
    this.pending.clear();
    this.retryAt = performance.now() + retryDelay(++this.fails);
  }

  private receive(m: MapReply): void {
    if (m.t === 'error') { this.fail(); return; }
    if (m.t === 'ready') this.ready = true;
    else {
      this.pending.delete(m.key);
      this.cache.set(m.key, m.bitmap);
      this.fails = 0;
      this.trim();
      this.version++;
      this.onTile?.();
    }
    this.pump();
  }

  /**
   * Vyhodí nejstarší dlaždice nad mez, nikdy však ty, které jsou právě vidět: ty by se hned žádaly znovu.
   * Se zavřenou velkou mapou je mez nižší a drží se i hrubý přehled.
   */
  private trim(): void {
    const open = this.wanted.big.length > 0;
    const keep = open ? [] : tilesIn(this.world, MAX_LEVEL, this.world);
    const wanted = new Set([...this.wanted.mini, ...this.wanted.big, ...keep].map(tile => tileKey(this.theme, tile)));
    const limit = open ? Math.max(CACHE, wanted.size + SPARE) : Math.max(CACHE_CLOSED, wanted.size);
    for (const [key, bitmap] of this.cache) {
      if (this.cache.size <= limit) break;
      if (wanted.has(key)) continue;
      bitmap.close(); this.cache.delete(key);
    }
  }

  private pump(): void {
    if (!this.ready) return;
    for (const tile of [...this.wanted.mini, ...this.wanted.big]) {
      if (this.pending.size >= IN_FLIGHT) return;
      const key = tileKey(this.theme, tile);
      if (this.cache.has(key) || this.pending.has(key)) continue;
      this.pending.add(key);
      this.send({ t: 'tile', key, theme: this.theme, tile });
    }
  }

  private get(tile: TileId): ImageBitmap | undefined {
    const key = tileKey(this.theme, tile), hit = this.cache.get(key);
    // naposledy použité na konec, z cache vypadávají nejstarší
    if (hit) { this.cache.delete(key); this.cache.set(key, hit); }
    return hit;
  }

  /** Nakreslí výřez; `scale` = pixely plátna na metr v souřadnicích `toS`, `dpr` = pixely zařízení na pixel plátna. */
  draw(g: CanvasRenderingContext2D, toS: ToScreen, scale: number, dpr: number, view: MapRect, theme: MapTheme, layer: 'mini' | 'big'): boolean {
    this.start();
    this.theme = theme;
    const tiles = tilesIn(view, levelFor(scale * dpr), this.world);
    this.wanted[layer] = tiles;
    if (layer === 'big' && tiles.length) this.wanted.big = [...tiles, ...tilesIn(this.world, MAX_LEVEL, this.world)];
    let full = true;
    for (const tile of tiles) {
      let from: TileId = tile, bitmap = this.get(tile);
      while (!bitmap && from.level < MAX_LEVEL) { from = parentTile(from); bitmap = this.get(from); }
      if (!bitmap) { full = false; continue; }
      const m = tileMetres(tile.level), [x, y] = toS(tile.i * m, tile.j * m), size = m * scale;
      const part = TILE_PX / 2 ** (from.level - tile.level), f = 2 ** (from.level - tile.level);
      // o půl pixelu větší, aby mezi dlaždicemi neprosvítala spára
      g.drawImage(bitmap, (tile.i - from.i * f) * part, (tile.j - from.j * f) * part, part, part, x, y, size + .5, size + .5);
    }
    this.pump();
    return full;
  }
  /** Zavřená velká mapa: paměť se uvolní; hrubý přehled zůstane, ať se po otevření hned něco ukáže. */
  close(layer: 'big'): void { this.wanted[layer] = []; this.trim(); }
}
