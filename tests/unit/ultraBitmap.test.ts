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
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, blob: async () => new Blob() })));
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

it('při selhání kreslení povrchu zavře oba obrázky a další pokus uspěje', async () => {
  const { close, ctx } = images();
  ctx.drawImage.mockImplementationOnce(() => { throw new Error('canvas'); });
  await expect(loadSurfaceStack(['test'])).rejects.toThrow('canvas');
  expect(close).toHaveBeenCalledTimes(2);
  const stack = await loadSurfaceStack(['test']);
  expect(stack.image.depth).toBe(2);
  expect(close).toHaveBeenCalledTimes(4);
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
  const { a, b } = await loadSurfaceArrays(['kámen', 'omítka'], 2, (colors, size) => {
    expect(size).toBe(2);
    colors[1].set([42, 87, 130, 255]);
  });
  // Druhá vrstva, první řádek po obrácení osy Y.
  expect(Array.from(a.image.data!.slice(24, 28))).toEqual([42, 87, 130, 255]);
  expect(a.image.data!.slice(0, 16).every(x => x === 0)).toBe(true);
  expect(b.image.data!.every(x => x === 0)).toBe(true);
  a.dispose();
  b.dispose();
});
