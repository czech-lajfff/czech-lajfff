// Povrchy úrovně Ultra (docs/ULTRA-POVRCHY.md): dvojice polí textur, vrstva = jeden materiál.
// a = barva (sRGB), b = normála x, y (OpenGL) a drsnost. Stahují se jen v Ultra.
import * as THREE from 'three';
import { queueArrayUpload } from '../../render/arrayUpload';
import { uploadOnce } from '../../render/uploadOnce';
import { ULTRA_TEXTURE_PX } from './textureSize';
import { fetchIdleBytes } from '../../data/idleFetch';

const SURFACE_IDLE_MS = 15_000;

const ROOT = `${import.meta.env.BASE_URL}textures/ultra/`;

async function fetchBytes(file: string): Promise<ArrayBuffer> {
  const res = await fetchIdleBytes(`${ROOT}${file}.webp`, { idleMs: SURFACE_IDLE_MS, label: `${file}.webp` });
  if (!res.ok || !res.bytes) throw new Error(`${file}: HTTP ${res.status}`);
  return res.bytes;
}

export type LayerPaint = (pixels: Uint8ClampedArray, size: number, layer: number) => void;

/**
 * Stahuje všechny vrstvy souběžně, ale dekóduje a převrací je po jedné přes jediný opakovaně použitý
 * canvas: současně tak žije nejvýš jedna ImageBitmap a jedno ImageData, komprimované bajty se uvolní hned po dekódování.
 */
async function fillLayers(
  data: Uint8Array,
  buffers: (ArrayBuffer | undefined)[],
  from: number,
  count: number,
  size: number,
  ctx: CanvasRenderingContext2D,
  paint?: LayerPaint,
): Promise<void> {
  const row = size * 4;
  for (let l = 0; l < count; l++) {
    const idx = from + l;
    const bytes = buffers[idx]!;
    buffers[idx] = undefined;
    // bez převodu barev a bez násobení alfou: normály a drsnost jsou čísla, ne barvy
    const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/webp' }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none', resizeWidth: size, resizeHeight: size });
    try {
      // Vyčistit plátno před každou vrstvou, aby průhledné pixely nepřenášely obsah předchozí vrstvy.
      ctx.clearRect(0, 0, size, size);
      ctx.drawImage(bmp, 0, 0);
      const src = ctx.getImageData(0, 0, size, size).data;
      paint?.(src, size, l);
      // řádky pozpátku: v metrech roste svisle nahoru, obrázek odshora
      for (let y = 0; y < size; y++) data.set(src.subarray(y * row, (y + 1) * row), (l * size + size - 1 - y) * row);
    } finally {
      bmp.close();
    }
  }
}

function makeArrayTexture(name: string, data: Uint8Array, size: number, depth: number, colorSpace: string): THREE.DataArrayTexture {
  const t = new THREE.DataArrayTexture(data, size, size, depth);
  t.name = name;
  t.colorSpace = colorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return uploadOnce(t);
}

function scratchContext(size: number): CanvasRenderingContext2D {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  return canvas.getContext('2d', { willReadFrequently: true })!;
}

/** všechny vrstvy v jediném poli (nejdřív barvy, pak normály) pro shadery na hranici 16 textur; barvu převádí shader */
export async function loadSurfaceStack(names: readonly string[], size = ULTRA_TEXTURE_PX): Promise<THREE.DataArrayTexture> {
  const files = [...names.map((n) => `${n}-a`), ...names.map((n) => `${n}-b`)];
  const buffers: (ArrayBuffer | undefined)[] = await Promise.all(files.map(fetchBytes));
  const data = new Uint8Array(size * size * 4 * buffers.length);
  await fillLayers(data, buffers, 0, buffers.length, size, scratchContext(size));
  const texture = makeArrayTexture('ultra-surfaces-stack', data, size, files.length, THREE.NoColorSpace);
  await queueArrayUpload(texture);
  return texture;
}

export interface SurfaceArrays { a: THREE.DataArrayTexture; b: THREE.DataArrayTexture }

/** `names` = pořadí vrstev; textura se v metrech opakuje podle shaderu */
export async function loadSurfaceArrays(names: readonly string[], size = ULTRA_TEXTURE_PX, paint?: LayerPaint): Promise<SurfaceArrays> {
  const files = [...names.map((n) => `${n}-a`), ...names.map((n) => `${n}-b`)];
  const buffers: (ArrayBuffer | undefined)[] = await Promise.all(files.map(fetchBytes));
  const dataA = new Uint8Array(size * size * 4 * names.length);
  const dataB = new Uint8Array(size * size * 4 * names.length);
  const ctx = scratchContext(size);
  await fillLayers(dataA, buffers, 0, names.length, size, ctx, paint);
  await fillLayers(dataB, buffers, names.length, names.length, size, ctx);
  const arrays = {
    a: makeArrayTexture('ultra-surfaces-a', dataA, size, names.length, THREE.SRGBColorSpace),
    b: makeArrayTexture('ultra-surfaces-b', dataB, size, names.length, THREE.NoColorSpace),
  };
  await queueArrayUpload(arrays.a, arrays.b);
  return arrays;
}
