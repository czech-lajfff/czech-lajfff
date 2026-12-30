import { afterEach, expect, it, vi } from 'vitest';
import { decodeLayers } from '../../src/world/ultra/landmarks/stone';
import { loadSurfaceArrays, loadSurfaceStack } from '../../src/world/ultra/surfaceArrays';

vi.mock('../../src/world/ultra/textureSize', () => ({ ULTRA_TEXTURE_PX: 2 }));
afterEach(() => { vi.unstubAllGlobals(); });

function images() {
  const close = vi.fn();
  const ctx = {
    clearRect() {}, drawImage: vi.fn(),
    getImageData: () => ({ data: new Uint8ClampedArray(16) }),
  };
  vi.stubGlobal('OffscreenCanvas', class { getContext() { return ctx; } });
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) });
  vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ close })));
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(0) })));
  return { close, ctx };
}

it('při výpadku vrstvy kamene zavře i ostatní obrázky a další pokus uspěje', async () => {
  const { close } = images();
  vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 404 }));
  await expect(decodeLayers('/', 0)).rejects.toThrow('HTTP 404');
  await vi.waitFor(() => expect(createImageBitmap).toHaveBeenCalledTimes(5));
  expect(close).toHaveBeenCalledTimes(5);
  expect(await decodeLayers('/', 0)).toHaveLength(6 * 16);
  expect(close).toHaveBeenCalledTimes(11);
});

it('při selhání kreslení povrchu zavře bitmapu a další pokus uspěje', async () => {
  const { close, ctx } = images();
  ctx.drawImage.mockImplementationOnce(() => { throw new Error('canvas'); });
  await expect(loadSurfaceStack(['test'])).rejects.toThrow('canvas');
  expect(close).toHaveBeenCalledTimes(1);
  const stack = await loadSurfaceStack(['test']);
  expect(stack.image.depth).toBe(2);
  expect(close).toHaveBeenCalledTimes(3);
  stack.dispose();
});

it('uloží opožděnou první vrstvu na začátek pole', async () => {
  const { close, ctx } = images();
  let resume!: (res: Response) => void;
  vi.mocked(fetch).mockReturnValueOnce(new Promise<Response>((resolve) => { resume = resolve; }));
  ctx.getImageData = () => ({ data: new Uint8ClampedArray(16).fill(close.mock.calls.length) });
  const result = decodeLayers('/', 0);
  await vi.waitFor(() => expect(close).toHaveBeenCalledTimes(5));
  resume(new Response(new Blob()));
  const layers = await result;
  expect(layers[0]).toBe(6);
  expect(layers[16]).toBe(1);
});

it('přenese malbu omítky do barvy před sestavením vrstev a zachová normály', async () => {
  images();
  const { a, b } = await loadSurfaceArrays(['kámen', 'omítka'], 2, (pixels, size, layer) => {
    expect(size).toBe(2);
    if (layer === 1) pixels.set([42, 87, 130, 255]);
  });
  // Druhá vrstva, první řádek po obrácení osy Y.
  expect(Array.from(a.image.data!.slice(24, 28))).toEqual([42, 87, 130, 255]);
  expect(a.image.data!.slice(0, 16).every(x => x === 0)).toBe(true);
  expect(b.image.data!.every(x => x === 0)).toBe(true);
  a.dispose();
  b.dispose();
});

it('povrchy jsou bajt po bajtu shodné s referencí, čistí jediný canvas a drží nejvýš jednu ImageBitmap a jedno zpracovávané ImageData', async () => {
  const names = ['stone', 'plaster', 'brick'];
  const size = 2;
  const row = size * 4;
  const layerBytes = size * row;
  // Každá vrstva má vlastní hodnoty barvy, normál i alfy.
  const samples = new Map<string, Uint8ClampedArray>();
  names.forEach((name, i) => {
    samples.set(`${name}-a`, Uint8ClampedArray.from({ length: layerBytes }, (_, k) => (i * 53 + k * 7 + (k % 4 === 3 ? 200 : 11)) & 255));
    samples.set(`${name}-b`, Uint8ClampedArray.from({ length: layerBytes }, (_, k) => (i * 97 + k * 13 + 31) & 255));
  });
  const sgraffitoMask = [10, 20, 30, 40];
  const applySgraffito = (px: Uint8ClampedArray) => {
    for (let j = 0; j < sgraffitoMask.length; j++) px[j * 4 + 3] = sgraffitoMask[j];
  };

  // Reference: původní postup (všechny vrstvy v paměti před překopírováním).
  const refFlip = (layers: Uint8ClampedArray[]) => {
    const out = new Uint8Array(layerBytes * layers.length);
    layers.forEach((src, l) => {
      for (let y = 0; y < size; y++) out.set(src.subarray(y * row, (y + 1) * row), (l * size + size - 1 - y) * row);
    });
    return out;
  };
  const refA = names.map((n) => new Uint8ClampedArray(samples.get(`${n}-a`)!));
  applySgraffito(refA[1]);
  const refB = names.map((n) => new Uint8ClampedArray(samples.get(`${n}-b`)!));
  const expectedA = refFlip(refA);
  const expectedB = refFlip(refB);
  const expectedStack = refFlip([...names.map((n) => samples.get(`${n}-a`)!), ...names.map((n) => samples.get(`${n}-b`)!)]);

  let canvasCount = 0;
  let clearedBeforeDraw = 0;
  let currentClosed = 0;
  let liveBitmaps = 0;
  let peakBitmaps = 0;
  let liveImageData = 0;
  let peakImageData = 0;
  const canvasBuf = new Uint8ClampedArray(layerBytes);
  const close = vi.fn(() => {
    currentClosed++;
    if (liveBitmaps > 0) liveBitmaps--;
    if (liveImageData > 0) liveImageData--;
  });
  const ctx = {
    clearRect: vi.fn(() => {
      canvasBuf.fill(0);
      clearedBeforeDraw++;
    }),
    drawImage: vi.fn((bmp: { key: string }) => {
      const src = samples.get(bmp.key)!;
      for (let i = 0; i < src.length; i++) canvasBuf[i] = src[i];
    }),
    getImageData: vi.fn(() => {
      liveImageData++;
      if (liveImageData > peakImageData) peakImageData = liveImageData;
      return { data: new Uint8ClampedArray(canvasBuf) };
    }),
  };
  vi.stubGlobal('document', { createElement: () => { canvasCount++; return { getContext: () => ctx }; } });
  vi.stubGlobal('createImageBitmap', vi.fn(async (blob: Blob) => {
    liveBitmaps++;
    if (liveBitmaps > peakBitmaps) peakBitmaps = liveBitmaps;
    const key = await blob.text();
    return { key, close };
  }));
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const file = String(url).split('/').pop()!.replace('.webp', '');
    return { ok: true, status: 200, arrayBuffer: async () => new TextEncoder().encode(file).buffer };
  }));

  const { a, b } = await loadSurfaceArrays(names, size, (pixels, _s, layer) => {
    if (layer === 1) applySgraffito(pixels);
  });
  expect(canvasCount).toBe(1);
  expect(clearedBeforeDraw).toBe(names.length * 2);
  expect(peakBitmaps).toBe(1);
  expect(peakImageData).toBe(1);
  expect(currentClosed).toBe(names.length * 2);
  expect(Array.from(a.image.data!)).toEqual(Array.from(expectedA));
  expect(Array.from(b.image.data!)).toEqual(Array.from(expectedB));
  a.dispose();
  b.dispose();

  canvasCount = clearedBeforeDraw = currentClosed = liveBitmaps = peakBitmaps = liveImageData = peakImageData = 0;
  const stack = await loadSurfaceStack(names, size);
  expect(canvasCount).toBe(1);
  expect(clearedBeforeDraw).toBe(names.length * 2);
  expect(peakBitmaps).toBe(1);
  expect(peakImageData).toBe(1);
  expect(currentClosed).toBe(names.length * 2);
  expect(Array.from(stack.image.data!)).toEqual(Array.from(expectedStack));
  stack.dispose();

  // Chyba uprostřed sestavování zavře právě dekódovanou bitmapu a další vrstvy už nedekóduje.
  currentClosed = liveBitmaps = liveImageData = 0;
  let drawIndex = 0;
  ctx.drawImage.mockImplementationOnce(() => { drawIndex++; }).mockImplementationOnce(() => { drawIndex++; throw new Error('layer-fail'); });
  await expect(loadSurfaceArrays(names, size)).rejects.toThrow('layer-fail');
  expect(currentClosed).toBe(2);
  expect(liveBitmaps).toBe(0);
  expect(drawIndex).toBe(2);

  // Alokace cílového pole proběhne před dekódováním, takže při RangeError nežije žádná bitmapa.
  currentClosed = liveBitmaps = peakBitmaps = 0;
  const origUint8 = globalThis.Uint8Array;
  vi.stubGlobal('Uint8Array', new Proxy(origUint8, {
    construct(target, args, newTarget) {
      if (args.length === 1 && args[0] === layerBytes * names.length * 2) throw new RangeError('oom');
      return Reflect.construct(target, args, newTarget);
    },
  }));
  await expect(loadSurfaceStack(names, size)).rejects.toThrow('oom');
  expect(peakBitmaps).toBe(0);
});
