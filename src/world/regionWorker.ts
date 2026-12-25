// Web Worker okolí Prahy: stáhne texturu krajinného pokryvu (indexovaný PNG) a linie silnic/řek, domaluje
// linie a vrátí RGBA pro postupný upload na GPU + zmenšenou bitmapu pro mapy. Hlavní vlákno nečeká.
import { decodeLines } from '../data/regionCodec.mjs';
import { decodeIndexedPng, indexedToRgba } from './indexedPng';
import { paintLines } from './regionPaint';
import { fetchArrayBufferWithTimeout, REGION_FETCH_TIMEOUT_MS } from './fetchTimeout';

interface Req { pngUrl: string; linesUrl: string; rect: { minX: number; minZ: number; maxX: number; maxZ: number }; px: number }

self.onmessage = async (e: MessageEvent<Req>) => {
  const { pngUrl, linesUrl, rect, px } = e.data;
  const abort = new AbortController();
  try {
    const t0 = performance.now();
    const progress = () => (self as unknown as Worker).postMessage({ t: 'progress' });
    // PNG dekóduje worker sám (indexedPng.ts): createImageBitmap(blob) Firefox dekóduje na hlavním vlákně (#139)
    const [pngBuf, linesBuf] = await Promise.all([
      fetchArrayBufferWithTimeout(pngUrl, REGION_FETCH_TIMEOUT_MS, 'Vypršel čas na načtení textury okolí', { signal: abort.signal, onActivity: progress }),
      fetchArrayBufferWithTimeout(linesUrl, REGION_FETCH_TIMEOUT_MS, 'Vypršel čas na načtení linií okolí', { signal: abort.signal, onActivity: progress }),
    ]);
    const img = await decodeIndexedPng(pngBuf);
    const lines = decodeLines(linesBuf);
    const cv = new OffscreenCanvas(px, px);
    const g = cv.getContext('2d', { willReadFrequently: true });
    if (!g) throw new Error('OffscreenCanvas 2D není k dispozici');
    g.imageSmoothingEnabled = false;
    const data = new ImageData(indexedToRgba(img), img.width, img.height);
    if (img.width === px && img.height === px) g.putImageData(data, 0, 0);
    else { const bmp = await createImageBitmap(data); g.drawImage(bmp, 0, 0, px, px); bmp.close(); }
    paintLines(g, rect, px, lines);
    const rgba = g.getImageData(0, 0, px, px).data.buffer;
    const map = await createImageBitmap(cv, { resizeWidth: 1024, resizeHeight: 1024 });
    (self as unknown as Worker).postMessage({ t: 'ok', tex: { rgba, px, map }, ms: performance.now() - t0 }, [rgba, map]);
  } catch (err) {
    abort.abort();
    (self as unknown as Worker).postMessage({ t: 'error', message: (err as Error).message });
  }
};
