// Povrchy úrovně Ultra (docs/ULTRA-POVRCHY.md): dvojice polí textur, vrstva = jeden materiál.
// a = barva (sRGB), b = normála x, y (OpenGL) a drsnost. Stahují se jen v Ultra.
import * as THREE from 'three';
import { queueArrayUpload } from '../../render/arrayUpload';
import { uploadOnce } from '../../render/uploadOnce';
import { ULTRA_TEXTURE_PX } from './textureSize';

const ROOT = `${import.meta.env.BASE_URL}textures/ultra/`;

async function pixels(file: string, size: number): Promise<Uint8ClampedArray> {
  const res = await fetch(`${ROOT}${file}.webp`);
  if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
  // bez převodu barev a bez násobení alfou: normály a drsnost jsou čísla, ne barvy
  const image = await createImageBitmap(await res.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none', resizeWidth: size, resizeHeight: size });
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(image, 0, 0);
    return ctx.getImageData(0, 0, size, size).data;
  } finally { image.close(); }
}

function arrayTexture(name: string, layers: Uint8ClampedArray[], size: number, colorSpace: string): THREE.DataArrayTexture {
  const data = new Uint8Array(size * size * 4 * layers.length);
  // řádky pozpátku: v metrech roste svisle nahoru, obrázek odshora
  layers.forEach((src, l) => {
    for (let y = 0; y < size; y++) data.set(src.subarray(y * size * 4, (y + 1) * size * 4), (l * size + size - 1 - y) * size * 4);
  });
  const t = new THREE.DataArrayTexture(data, size, size, layers.length);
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
const load = (names: readonly string[], map: 'a' | 'b', size: number): Promise<Uint8ClampedArray[]> => Promise.all(names.map((n) => pixels(`${n}-${map}`, size)));

/** všechny vrstvy v jediném poli (nejdřív barvy, pak normály) pro shadery na hranici 16 textur; barvu převádí shader */
export async function loadSurfaceStack(names: readonly string[], size = ULTRA_TEXTURE_PX): Promise<THREE.DataArrayTexture> {
  const [a, b] = await Promise.all([load(names, 'a', size), load(names, 'b', size)]);
  const texture = arrayTexture('ultra-surfaces-stack', [...a, ...b], size, THREE.NoColorSpace);
  await queueArrayUpload(texture);
  return texture;
}

export interface SurfaceArrays { a: THREE.DataArrayTexture; b: THREE.DataArrayTexture }

/** `names` = pořadí vrstev; textura se v metrech opakuje podle shaderu */
export async function loadSurfaceArrays(names: readonly string[], size = ULTRA_TEXTURE_PX, paint?: (pixels: Uint8ClampedArray[], size: number) => void): Promise<SurfaceArrays> {
  const [a, b] = await Promise.all([load(names, 'a', size), load(names, 'b', size)]);
  paint?.(a, size);
  const arrays = { a: arrayTexture('ultra-surfaces-a', a, size, THREE.SRGBColorSpace), b: arrayTexture('ultra-surfaces-b', b, size, THREE.NoColorSpace) };
  await queueArrayUpload(arrays.a, arrays.b);
  return arrays;
}
