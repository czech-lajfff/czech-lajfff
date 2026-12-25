// Textury předmětů Ultra (public/textures/ultra): každá se stáhne jednou a sdílí ji trh i mobiliář.
import * as THREE from 'three';

const cache = new Map<string, Promise<THREE.Texture>>();

export function ultraTexture(name: string, color: boolean, repeat: boolean): Promise<THREE.Texture> {
  let p = cache.get(name);
  if (!p) {
    p = new THREE.TextureLoader().loadAsync(`${import.meta.env.BASE_URL}textures/ultra/${name}.webp`).then((t) => {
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
