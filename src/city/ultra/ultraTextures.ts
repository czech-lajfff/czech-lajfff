// Textury předmětů Ultra (public/textures/ultra): každá se stáhne jednou a sdílí ji trh i mobiliář.
import * as THREE from 'three';
import { loadIdleTexture } from '../../render/idleAssets';
import { ultraMode } from '../../render/ultraMode';

const cache = new Map<string, Promise<THREE.Texture>>();
let onGpu = true;

export function ultraTexture(name: string, color: boolean, repeat: boolean): Promise<THREE.Texture> {
  onGpu = true;
  let p = cache.get(name);
  if (!p) {
    const file = `${name}.webp`;
    p = loadIdleTexture(`${import.meta.env.BASE_URL}textures/ultra/${file}`, file).then((t) => {
      t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
      t.anisotropy = 8;
      return t;
    });
    cache.set(name, p);
    // po chybě sítě půjde zkusit znovu (ultraMode opakuje s prodlevou)
    p.catch(() => cache.delete(name));
  }
  return p;
}

/** po delším vypnutí ulice: obrázky zůstanou, z karty zmizí; další zapnutí je jen znovu nahraje */
export function releaseUltraTextures(): void {
  if (!onGpu || ultraMode.has('street')) return;
  onGpu = false;
  for (const p of cache.values()) void p.then((t) => t.dispose(), () => {});
}
