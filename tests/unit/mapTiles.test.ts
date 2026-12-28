import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CACHE, CACHE_CLOSED, MapTiles } from '../../src/ui/MapTiles';
import type { MapRect } from '../../src/ui/mapGrid';
import type { MapReply, MapRequest } from '../../src/ui/mapWorker';

const WORLD: MapRect = { minX: -6000, minZ: -5500, maxX: 6000, maxZ: 5500 };
const closed = vi.fn();

/** Worker bez vlákna: odpovědi čekají ve frontě, aby test řídil jejich pořadí. */
class FakeWorker {
  static last: FakeWorker;
  onmessage: ((e: { data: MapReply }) => void) | null = null;
  onerror: (() => void) | null = null;
  requests: string[] = [];
  private queue: MapReply[] = [];
  constructor() { FakeWorker.last = this; }
  postMessage(m: MapRequest): void {
    if (m.t === 'init') { this.queue.push({ t: 'ready' } as MapReply); return; }
    if (m.t !== 'tile') return;
    this.requests.push(m.key);
    this.queue.push({ t: 'tile', key: m.key, bitmap: { key: m.key, close: () => closed(m.key) } } as unknown as MapReply);
  }
  terminate(): void { this.queue = []; }
  /** vyřídí nejvýš `max` odpovědí; vrátí, kolik jich bylo */
  drain(max = 1000): number {
    let n = 0;
    while (this.queue.length && n < max) { this.onmessage?.({ data: this.queue.shift()! }); n++; }
    return n;
  }
}

function open(width: number, height: number, scale: number, cx = 0, cz = 0) {
  const tiles = new MapTiles(WORLD, () => '');
  const drawn: string[] = [];
  const g = { drawImage: (bitmap: { key: string }) => drawn.push(bitmap.key) } as unknown as CanvasRenderingContext2D;
  const draw = (x = cx, z = cz, w = width, h = height, layer: 'big' | 'mini' = 'big'): boolean => {
    drawn.length = 0;
    const view = { minX: x - w / 2 / scale, maxX: x + w / 2 / scale, minZ: z - h / 2 / scale, maxZ: z + h / 2 / scale };
    return tiles.draw(g, (px, pz) => [(px - view.minX) * scale, (pz - view.minZ) * scale], scale, 1, view, 'day', layer);
  };
  // jako ve hře: každá nová dlaždice mapu překreslí
  tiles.onTile = () => { draw(); };
  const size = () => (tiles as unknown as { cache: Map<string, unknown> }).cache.size;
  return { tiles, draw, drawn, size };
}

beforeEach(() => { closed.mockClear(); vi.stubGlobal('Worker', FakeWorker); });
afterEach(() => vi.unstubAllGlobals());

describe('dlaždice velké mapy', () => {
  it.each([[2560, 1440], [3840, 2160]])('výřez %i×%i dokreslí každou dlaždici jednou a pak už nic nežádá', (width, height) => {
    // dlaždice 512 m má na displeji jen 330 px (pod 326 px už mapa bere hrubší úroveň): nejvíc dlaždic, jaké může výřez potřebovat
    const map = open(width, height, 330 / 512, 90, -140);
    map.draw(-300, 200, 220, 220, 'mini');
    map.draw();
    const worker = FakeWorker.last;
    expect(worker.drain()).toBeLessThan(1000);
    const { requests } = worker;
    expect(requests.length).toBeGreaterThan(width > 3000 ? CACHE : 40);
    expect(new Set(requests).size).toBe(requests.length);
    expect(closed).not.toHaveBeenCalled();

    const before = requests.length;
    expect(map.draw()).toBe(true);
    expect(map.drawn.every(key => key.startsWith('day/0/'))).toBe(true);
    expect(worker.drain()).toBe(0);
    expect(requests).toHaveLength(before);
  });

  it('po zavření velké mapy se paměť uvolní, minimapa i hrubý přehled zůstanou', () => {
    const map = open(3840, 2160, 330 / 512);
    map.draw(0, 0, 220, 220, 'mini');
    map.draw();
    FakeWorker.last.drain();
    expect(map.size()).toBeGreaterThan(CACHE);
    map.tiles.close('big');
    expect(map.size()).toBe(CACHE_CLOSED);
    const cached = [...(map.tiles as unknown as { cache: Map<string, unknown> }).cache.keys()];
    expect(cached.filter(key => key.startsWith('day/4/'))).toHaveLength(4);
    const before = FakeWorker.last.requests.length;
    expect(map.draw(0, 0, 220, 220, 'mini')).toBe(true);
    expect(FakeWorker.last.requests).toHaveLength(before);

    // chůze s minimapou mez znovu nezvedne a přehled nevyhodí
    closed.mockClear();
    for (let x = -5000; x <= 5000; x += 500) {
      map.tiles.onTile = () => { map.draw(x, 0, 220, 220, 'mini'); };
      map.draw(x, 0, 220, 220, 'mini');
      FakeWorker.last.drain();
      expect(map.size()).toBeLessThanOrEqual(CACHE_CLOSED);
    }
    expect(closed).toHaveBeenCalled();
    expect(closed.mock.calls.filter(([key]) => String(key).startsWith('day/4/'))).toHaveLength(0);
  });

  it('posun po městě paměť nezvětšuje bez konce a viditelné dlaždice nechá', () => {
    const map = open(1280, 720, 330 / 512);
    for (let x = -5000; x <= 5000; x += 500) {
      map.tiles.onTile = () => { map.draw(x, 0); };
      map.draw(x, 0);
      FakeWorker.last.drain();
      expect(map.draw(x, 0)).toBe(true);
      expect(map.size()).toBeLessThanOrEqual(CACHE);
    }
    expect(closed).toHaveBeenCalled();
  });
});
